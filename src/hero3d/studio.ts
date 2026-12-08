// The studio: scene, render-on-demand loop, plan state with springs, and the
// direct-manipulation handles. index.ts wraps it in the public Hero contract.

import { Group, Mesh, PerspectiveCamera, Scene, Vector2, Vector3, type WebGLRenderer } from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  ADVANCE_MM, JAW_MM, LABIOMENTAL_BASE_DEG, POGONION_BASE_MM, RETRACT_MM, labiomentalRaw, readAnatomy, type Anatomy,
} from './anatomy';
import { FaceLayer } from './face';
import { History, JAW_MAX, JAW_MIN, NEUTRAL, PROJECTION_MAX, PROJECTION_MIN, type Plan } from './history';
import { loadHead, type HeadParts } from './loader';
import { boneMaterial, depthOnlyMaterial, disposeMaterial, enamelMaterial, shellMaterial } from './materials';
import { createOrbit, Pendulum, placeCamera, setDistanceLimits } from './orbit';
import { HANDLE_IDS, Overlay, type HandleId, type Palette } from './overlay';
import { Spring, rubberband } from './springs';
import { FOV, Lighting, createRenderer, frame } from './stage';
import type { FaceMesh, Measure, PlanState } from './index';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

type Drag = {
  id: HandleId;
  pointerId: number;
  start: Vector2;
  startValue: number;
  /** screen direction (unit) and pixels per mm along the drag axis */
  axis: Vector2;
  pxPerMm: number;
  moved: boolean;
  samples: { t: number; v: number }[];
};

export class Studio {
  readonly renderer: WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV, 1, 0.01, 5);
  private controls!: OrbitControls;
  private lighting = new Lighting(this.scene);
  private live: HTMLElement;
  private parts: HeadParts | null = null;
  private anatomy: Anatomy | null = null;
  private overlay: Overlay | null = null;
  private face: FaceLayer | null = null;
  private skinMat = shellMaterial({ layer: 'near' });
  private skinBackMat = shellMaterial({ layer: 'far', uniforms: this.skinMat.userData.uniforms });
  private headCentre = new Vector3(0, 0, 0.01);
  private depthMat = depthOnlyMaterial();
  private mats = [boneMaterial(), enamelMaterial()];
  private boneMorph: number[] = [];
  private skinMorph: number[] = [];
  private morphIndex: Record<string, number> = {};
  private labiomental0 = 0;

  // Plan and motion.
  plan: Plan = { ...NEUTRAL };
  private history = new History();
  private projection = new Spring(0, 0.78, 0.42, 1e-3);
  private cleft = new Spring(0, 0.72, 0.5, 1e-3);
  private jaw = new Spring(0, 0.8, 0.45, 1e-3);
  private skin = new Spring(0, 1, 0.32, 1e-3);
  private reveal = new Spring(0, 1, 0.6, 1e-3);
  private bone = new Spring(1, 1, 0.32, 1e-3);
  private emphasis = Object.fromEntries(HANDLE_IDS.map((id) => [id, new Spring(0, 1, 0.18, 1e-3)])) as Record<HandleId, Spring>;
  private skinTarget = 0.6;
  private skinEntered = false;
  private handlesVisible = true;
  private hovered: HandleId | null = null;
  private pressed: HandleId | null = null;
  private drag: Drag | null = null;
  private focused = false;
  private pendulum = new Pendulum(!reducedMotion.matches);
  private distance = 1;

  // Loop and lifecycle.
  private raf = 0;
  private last = 0;
  private onScreen = true;
  private contextLost = false;
  private disposed = false;
  private measureDirty = true;
  private commitTimer = 0;
  private listeners: Array<() => void> = [];
  private measureCb: ((m: Measure) => void) | null = null;
  private stateCb: ((s: PlanState) => void) | null = null;
  private palette: Palette;
  readonly stats = { frames: 0, cpuMs: 0 };
  readonly ready: Promise<void>;

  constructor(private el: HTMLElement) {
    this.renderer = createRenderer();
    this.canvas = this.renderer.domElement;
    this.palette = readPalette(el);
    this.live = document.createElement('p');
    this.live.setAttribute('aria-live', 'polite');
    this.live.setAttribute('role', 'status');
    Object.assign(this.live.style, {
      position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap', margin: '0',
    });
    this.setupCanvas();
    this.ready = this.load();
  }

  /* ------------------------------------------------------------------ setup */

  private setupCanvas() {
    const c = this.canvas;
    c.tabIndex = 0;
    c.setAttribute('role', 'slider');
    c.setAttribute('aria-roledescription', '3D chin model');
    c.setAttribute('aria-label', 'Chin projection');
    c.setAttribute('aria-valuemin', String(PROJECTION_MIN));
    c.setAttribute('aria-valuemax', String(PROJECTION_MAX));
    c.setAttribute('aria-keyshortcuts', 'C');
    c.style.outlineOffset = '-3px';
    c.style.opacity = '0';
    c.style.transition = reducedMotion.matches ? 'opacity 150ms linear' : 'opacity 700ms cubic-bezier(0.16, 1, 0.3, 1)';
    this.updateAria();
  }

  private async load() {
    const parts = await loadHead();
    if (this.disposed) return;
    this.parts = parts;
    const bone = this.mats[0], enamel = this.mats[1];
    parts.skull.material = bone;
    parts.mandible.material = bone;
    parts.teeth.forEach((t) => (t.material = enamel));
    this.morphIndex = parts.mandible.morphTargetDictionary!;
    this.boneMorph = parts.mandible.morphTargetInfluences!;
    this.skinMorph = parts.skin.morphTargetInfluences!;
    // The lower teeth ride on the mandible: same keys in the same order, so they share its influences.
    const lower = parts.teeth[1];
    if (lower.morphTargetInfluences?.length === this.boneMorph.length) lower.morphTargetInfluences = this.boneMorph;

    // Explicit draw order, so each slider only ever changes its own layer:
    //   1 skin far layer: back faces and front faces beyond the head centre (far ear, far cheek)
    //   2 bone depth only, at every Bone value (no inner walls when faded; skin and overlay always test the same depth)
    //   3 bone and teeth colour, faded by opacity alone
    //   10 skin near layer: the front faces on the camera's side, over the bone
    //   20+ overlay
    parts.skin.material = this.skinMat;
    parts.skin.renderOrder = 10;
    const back = new Mesh(parts.skin.geometry, this.skinBackMat);
    back.name = 'SkinFar';
    back.renderOrder = 1;
    back.morphTargetInfluences = this.skinMorph;
    back.morphTargetDictionary = parts.skin.morphTargetDictionary;
    parts.skin.add(back);
    for (const m of [parts.skull, parts.mandible, ...parts.teeth]) {
      m.renderOrder = 3;
      const d = new Mesh(m.geometry, this.depthMat);
      d.name = `${m.name}Depth`;
      d.renderOrder = 2;
      if (m.morphTargetInfluences) {
        d.morphTargetInfluences = m.morphTargetInfluences;
        d.morphTargetDictionary = m.morphTargetDictionary;
      }
      m.add(d);
    }

    const anatomy = readAnatomy(parts);
    this.anatomy = anatomy;
    this.labiomental0 = labiomentalRaw(anatomy, this.influences(0, 0, 0));
    this.overlay = new Overlay(anatomy, this.palette);
    this.applyPalette();

    const world = new Group();
    world.add(parts.root, this.overlay.group);
    this.scene.add(world);
    this.lighting.buildEnvironment(this.renderer);

    const { width, height } = this.size();
    this.distance = frame(this.camera, width, height);
    this.controls = createOrbit(this.camera, this.canvas, this.distance);
    this.renderer.setSize(width, height, false);

    // Upload everything before the canvas appears, so the first visible frame is whole.
    // compileAsync warns where the parallel-compile extension is missing; plain compile is fine there.
    if (this.renderer.extensions.has('KHR_parallel_shader_compile')) await this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
    else this.renderer.compile(this.scene, this.camera);
    if (document.fonts) await Promise.race([document.fonts.load('500 11px "Geist Mono"'), wait(800)]).catch(() => {});
    if (this.disposed) return;
    this.bindEvents();
    this.renderFrame(0);
    this.el.append(this.canvas, this.live);
    this.el.dataset.ready = 'true';
    requestAnimationFrame(() => { this.canvas.style.opacity = '1'; });

    // Entry: bone first, the soft tissue a beat later, then the plan marks.
    const instant = reducedMotion.matches;
    const later = (ms: number, fn: () => void) => (instant ? fn() : this.later(ms, fn));
    later(250, () => { this.skinEntered = true; this.skin.target = this.skinTarget; this.invalidate(); });
    later(650, () => { this.reveal.target = 1; this.invalidate(); });
    if (instant) { this.skinEntered = true; this.skin.set(this.skinTarget); this.reveal.set(1); }
    this.measureDirty = true;
    this.invalidate();
  }

  private timers = new Set<number>();
  private later(ms: number, fn: () => void) {
    const id = window.setTimeout(() => { this.timers.delete(id); if (!this.disposed) fn(); }, ms);
    this.timers.add(id);
  }

  private size() {
    const r = this.el.getBoundingClientRect();
    return { width: Math.max(1, Math.round(r.width)), height: Math.max(1, Math.round(r.height)) };
  }

  private on<K extends keyof HTMLElementEventMap>(t: EventTarget, type: K | string, fn: (e: never) => void, opts?: AddEventListenerOptions) {
    t.addEventListener(type, fn as EventListener, opts);
    this.listeners.push(() => t.removeEventListener(type, fn as EventListener, opts));
  }

  private bindEvents() {
    const c = this.canvas;
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.el);
    const io = new IntersectionObserver(([e]) => { this.onScreen = e.isIntersecting; if (this.onScreen) this.invalidate(); });
    io.observe(this.el);
    this.listeners.push(() => ro.disconnect(), () => io.disconnect());
    this.on(document, 'visibilitychange', () => { if (!document.hidden) this.invalidate(); });

    this.controls.addEventListener('change', this.invalidate);
    this.controls.addEventListener('start', this.stopIdle);
    this.listeners.push(() => {
      this.controls.removeEventListener('change', this.invalidate);
      this.controls.removeEventListener('start', this.stopIdle);
    });

    // Capture phase on the canvas runs before OrbitControls' own listeners,
    // so a handle grab can claim the pointer before orbiting starts.
    this.on(c, 'pointerdown', (e: PointerEvent) => this.pointerDown(e), { capture: true });
    this.on(c, 'pointermove', (e: PointerEvent) => this.pointerMove(e));
    this.on(c, 'pointerup', (e: PointerEvent) => this.pointerUp(e));
    this.on(c, 'pointercancel', (e: PointerEvent) => this.pointerUp(e, true));
    this.on(c, 'pointerleave', () => { if (!this.drag) this.setHover(null); });
    this.on(c, 'wheel', (e: WheelEvent) => {
      this.controls.enableZoom = e.ctrlKey || e.metaKey;
      if (this.controls.enableZoom) this.stopIdle();
    }, { capture: true, passive: true });
    this.on(c, 'keydown', (e: KeyboardEvent) => this.keyDown(e));
    this.on(c, 'focus', () => { this.focused = true; this.stopIdle(); this.invalidate(); });
    this.on(c, 'blur', () => { this.focused = false; this.invalidate(); });
    this.on(c, 'webglcontextlost', (e: Event) => { e.preventDefault(); this.contextLost = true; cancelAnimationFrame(this.raf); this.raf = 0; });
    this.on(c, 'webglcontextrestored', () => {
      this.contextLost = false;
      this.lighting.buildEnvironment(this.renderer);
      this.invalidate();
    });
    this.on(reducedMotion, 'change', () => { if (reducedMotion.matches) this.pendulum.stop(); });

    const themeChange = () => { this.palette = readPalette(this.el); this.applyPalette(); this.invalidate(); };
    const mo = new MutationObserver(themeChange);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    this.listeners.push(() => mo.disconnect());
    this.on(matchMedia('(prefers-color-scheme: light)'), 'change', themeChange);
  }

  private resize() {
    const { width, height } = this.size();
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(width, height, false);
    const prev = this.distance;
    this.distance = frame(this.camera, width, height);
    // Keep the visitor's zoom ratio when the stage resizes.
    const offset = this.camera.position.clone().sub(this.controls.target);
    offset.multiplyScalar(this.distance / prev);
    this.camera.position.copy(this.controls.target).add(offset);
    setDistanceLimits(this.controls, this.distance);
    this.controls.update();
    this.invalidate();
  }

  private applyPalette() {
    const p = this.palette;
    this.overlay?.setPalette(p);
    const u = this.skinMat.userData.uniforms;
    // Warm skin tones for the edge and the slices; a cold green rim read as glass.
    u.uRim.value.set(p.light ? '#A86F57' : '#E9C2AC');
    u.uLine.value.set(p.light ? '#6B4A3C' : '#F2DCCF');
    this.face?.setRim(u.uRim.value, u.uLine.value);
  }

  /* --------------------------------------------------------------- the plan */

  /** Morph influences (in the meshes' morph order) for a projection, cleft and jaw. */
  private influences(mm: number, cleft: number, jawMm: number, out: number[] = [0, 0, 0, 0]) {
    const ix = this.morphIndex;
    out[ix.Advance] = Math.max(0, mm) / ADVANCE_MM;
    out[ix.Retract] = Math.max(0, -mm) / RETRACT_MM;
    out[ix.Cleft] = cleft;
    out[ix.JawWidth] = jawMm / JAW_MM;
    return out;
  }

  /** Change the plan. `commit`: 'now' records an undo step, 'soon' after input settles. */
  setPlan(next: Partial<Plan>, commit: 'now' | 'soon' | 'no' = 'now', animate = true) {
    const p = { ...this.plan, ...next };
    p.projection = clamp(p.projection, PROJECTION_MIN, PROJECTION_MAX);
    p.jaw = clamp(p.jaw, JAW_MIN, JAW_MAX);
    const changed = p.projection !== this.plan.projection || p.cleft !== this.plan.cleft || p.jaw !== this.plan.jaw;
    this.plan = p;
    const instant = !animate || reducedMotion.matches;
    for (const [s, v] of [[this.projection, p.projection], [this.cleft, p.cleft ? 1 : 0], [this.jaw, p.jaw]] as const) {
      if (instant) s.set(v); else s.target = v;
    }
    if (changed) {
      this.measureDirty = true;
      this.updateAria();
    }
    clearTimeout(this.commitTimer);
    if (commit === 'now') this.history.commit(this.plan);
    else if (commit === 'soon') this.commitTimer = window.setTimeout(() => this.history.commit(this.plan), 450);
    this.invalidate();
    return changed;
  }

  undo() { const p = this.history.undo(this.plan); if (p) { this.setPlan(p, 'no'); this.emitState(); this.announcePlan('Undone. '); } }
  redo() { const p = this.history.redo(); if (p) { this.setPlan(p, 'no'); this.emitState(); this.announcePlan('Redone. '); } }
  reset() {
    this.endDrag(false);
    if (this.setPlan({ ...NEUTRAL }, 'now')) this.announce('Reset to neutral.');
    this.emitState();
  }

  onState(cb: (s: PlanState) => void) {
    this.stateCb = cb;
  }

  /** Tell the page about a change that started here (handles, keys, history), so its controls follow. */
  emitState() {
    this.stateCb?.({ projectionMm: this.plan.projection, cleft: this.plan.cleft, jawWidth: this.plan.jaw });
  }

  setSkin(opacity: number) {
    this.skinTarget = clamp(opacity, 0, 1);
    // Before the entry beat has run, only remember the value. (A flag, not a test for 0: a visitor
    // can take the skin to 0 and back.)
    if (this.skinEntered) {
      if (reducedMotion.matches) this.skin.set(this.skinTarget); else this.skin.target = this.skinTarget;
    }
    this.invalidate();
  }

  /** Bone (and teeth) opacity, 0 to 1. Mirrors setSkin so the viewer can read either layer alone. */
  setBone(opacity: number) {
    const v = clamp(opacity, 0, 1);
    if (reducedMotion.matches) this.bone.set(v); else this.bone.target = v;
    this.invalidate();
  }

  setHandlesVisible(on: boolean) {
    this.handlesVisible = on;
    if (!on) { this.endDrag(true); this.setHover(null); }
    this.invalidate();
  }

  onMeasure(cb: (m: Measure) => void) {
    this.measureCb = cb;
    cb(this.measure());
  }

  /** The plan's measurements. Reported for the planned (target) position, so mirrored controls never chase the spring. */
  measure(): Measure {
    const p = this.plan;
    let lab = LABIOMENTAL_BASE_DEG - p.projection * 1.4;
    if (this.anatomy) {
      const raw = labiomentalRaw(this.anatomy, this.influences(p.projection, p.cleft ? 1 : 0, p.jaw));
      lab = LABIOMENTAL_BASE_DEG + (raw - this.labiomental0);
    }
    return {
      pogonionMm: POGONION_BASE_MM + p.projection,
      labiomentalDeg: Math.round(lab * 10) / 10,
      projectionMm: p.projection,
      cleft: p.cleft,
      jawWidthMm: p.jaw,
    };
  }

  /* ------------------------------------------------------------- face scan */

  loadFace(mesh: FaceMesh) {
    if (!this.parts || !this.anatomy) return;
    this.clearFace();
    this.face = new FaceLayer(mesh, this.parts, this.anatomy, this.skinMat.userData.uniforms);
    this.face.setRim(this.skinMat.userData.uniforms.uRim.value, this.skinMat.userData.uniforms.uLine.value);
    this.parts.root.add(this.face.object);
    this.parts.skin.visible = false;
    this.invalidate();
  }

  clearFace() {
    if (!this.face || !this.parts) return;
    this.face.dispose();
    this.face = null;
    this.parts.skin.visible = true;
    this.invalidate();
  }

  /* ------------------------------------------------------------------ input */

  private stopIdle = () => {
    this.pendulum.stop();
  };

  private local(e: PointerEvent | MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    return new Vector2(e.clientX - r.left, e.clientY - r.top);
  }

  private toScreen(p: Vector3) {
    const v = p.clone().project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return new Vector2((v.x * 0.5 + 0.5) * r.width, (-v.y * 0.5 + 0.5) * r.height);
  }

  private hit(at: Vector2, coarse: boolean): HandleId | null {
    if (!this.overlay || !this.handlesVisible || this.reveal.value < 0.5) return null;
    let best: HandleId | null = null, bestD = Infinity;
    for (const id of HANDLE_IDS) {
      const h = this.overlay.handles[id];
      const d = this.toScreen(h.at).distanceTo(at);
      const reach = h.radiusPx + (coarse ? 16 : 7);
      if (d < reach && d < bestD) { best = id; bestD = d; }
    }
    return best;
  }

  private setHover(id: HandleId | null) {
    if (this.hovered === id) return;
    this.hovered = id;
    this.canvas.style.cursor = id === 'cleft' ? 'pointer' : id ? 'grab' : '';
    this.invalidate();
  }

  /** Screen direction and pixels per millimetre of a world-space axis at a point. */
  private screenAxis(at: Vector3, dirPerMm: Vector3) {
    const a = this.toScreen(at), b = this.toScreen(at.clone().add(dirPerMm));
    const d = b.sub(a);
    const len = d.length();
    return { axis: len > 1e-6 ? d.divideScalar(len) : new Vector2(1, 0), pxPerMm: len };
  }

  private pointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    this.stopIdle();
    const at = this.local(e);
    const id = this.hit(at, e.pointerType !== 'mouse');
    if (!id || !this.overlay || !this.anatomy) return;
    // The handle owns this pointer: orbit must not start.
    e.stopImmediatePropagation();
    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    this.canvas.focus({ preventScroll: true });
    this.controls.enabled = false;
    this.pressed = id;
    this.setHover(id);
    this.canvas.style.cursor = id === 'cleft' ? 'pointer' : 'grabbing';

    const h = this.overlay.handles[id];
    let axis = new Vector2(1, 0), pxPerMm = 0, startValue = 0;
    if (id === 'pogonion') {
      ({ axis, pxPerMm } = this.screenAxis(h.at, this.anatomy.advanceDir.clone().normalize().multiplyScalar(0.001)));
      startValue = this.projection.value;
    } else if (id === 'gonionR' || id === 'gonionL') {
      const out = new Vector3(id === 'gonionL' ? 0.001 : -0.001, 0, 0);
      ({ axis, pxPerMm } = this.screenAxis(h.at, out));
      // Seen end-on (front or back view) the width axis collapses; fall back
      // to horizontal drag away from the head's centre on screen.
      if (pxPerMm < 1.2) {
        const centre = this.toScreen(this.controls.target);
        axis = new Vector2(Math.sign(this.toScreen(h.at).x - centre.x) || 1, 0);
        pxPerMm = 2.2;
      }
      startValue = this.jaw.value;
    }
    if (id !== 'cleft' && pxPerMm < 1.2) {
      // Pogonion seen head-on: forward is towards the viewer, so use vertical drag (up = forward).
      axis = new Vector2(0, -1);
      pxPerMm = 2.2;
    }
    this.drag = { id, pointerId: e.pointerId, start: at, startValue, axis, pxPerMm, moved: false, samples: [] };
    this.invalidate();
  }

  private pointerMove(e: PointerEvent) {
    const at = this.local(e);
    const d = this.drag;
    if (!d) {
      if (e.buttons === 0) this.setHover(this.hit(at, e.pointerType !== 'mouse'));
      return;
    }
    if (e.pointerId !== d.pointerId) return;
    const along = at.clone().sub(d.start).dot(d.axis);
    if (Math.abs(along) > 3) d.moved = true;
    if (d.id === 'cleft') return;
    const raw = d.startValue + along / d.pxPerMm;
    const now = performance.now();
    if (d.id === 'pogonion') {
      const v = rubberband(raw, PROJECTION_MIN, PROJECTION_MAX, 6);
      this.projection.set(v); // 1:1 under the pointer
      this.track(d, now, v);
      this.setPlan({ projection: clamp(v, PROJECTION_MIN, PROJECTION_MAX) }, 'no', false);
      this.projection.set(v);
    } else {
      const v = rubberband(raw, JAW_MIN, JAW_MAX, 3);
      this.track(d, now, v);
      this.setPlan({ jaw: clamp(v, JAW_MIN, JAW_MAX) }, 'no', false);
      this.jaw.set(v);
    }
  }

  private track(d: Drag, t: number, v: number) {
    d.samples.push({ t, v });
    while (d.samples.length > 2 && t - d.samples[0].t > 100) d.samples.shift();
  }

  private pointerUp(e: PointerEvent, cancelled = false) {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    if (d.id === 'cleft') {
      const over = this.hit(this.local(e), e.pointerType !== 'mouse') === 'cleft';
      if (!cancelled && over) this.toggleCleft();
      this.endDrag(false);
      return;
    }
    this.endDrag(!cancelled);
  }

  /** Finish a drag: project the release velocity, snap to 0.5 mm, hand the velocity to the spring. */
  private endDrag(withMomentum: boolean) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.pressed = null;
    this.controls.enabled = true;
    if (this.canvas.hasPointerCapture(d.pointerId)) this.canvas.releasePointerCapture(d.pointerId);
    this.canvas.style.cursor = this.hovered === 'cleft' ? 'pointer' : this.hovered ? 'grab' : '';
    if (d.id === 'cleft') { this.invalidate(); return; }

    const s = d.samples;
    const velocity = s.length > 1 && withMomentum ? (s[s.length - 1].v - s[0].v) / Math.max(16, s[s.length - 1].t - s[0].t) * 1000 : 0;
    const spring = d.id === 'pogonion' ? this.projection : this.jaw;
    const projected = spring.value + velocity * 0.099; // Apple's deceleration projection, rate 0.99
    const snapped = Math.round(projected * 2) / 2;
    if (d.id === 'pogonion') this.setPlan({ projection: snapped }, 'now');
    else this.setPlan({ jaw: snapped }, 'now');
    this.emitState();
    if (!reducedMotion.matches) spring.velocity = velocity;
    if (d.moved) this.announcePlan('', d.id === 'pogonion' ? 'projection' : 'jaw');
  }

  private toggleCleft() {
    this.setPlan({ cleft: !this.plan.cleft }, 'now');
    this.emitState();
    this.announce(this.plan.cleft ? 'Chin cleft on.' : 'Chin cleft off.');
  }

  private keyDown(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const step = e.shiftKey ? 0.25 : 1;
    let next: number | null = null;
    switch (e.key) {
      case 'ArrowUp': case 'ArrowRight': next = this.plan.projection + step; break;
      case 'ArrowDown': case 'ArrowLeft': next = this.plan.projection - step; break;
      case 'PageUp': next = this.plan.projection + 5; break;
      case 'PageDown': next = this.plan.projection - 5; break;
      case 'Home': next = PROJECTION_MIN; break;
      case 'End': next = PROJECTION_MAX; break;
      case 'c': case 'C': this.toggleCleft(); e.preventDefault(); this.stopIdle(); return;
      default: return;
    }
    e.preventDefault();
    this.stopIdle();
    // Keep quarter-millimetre steps on the grid even after a fractional drag.
    next = Math.round(next / 0.25) * 0.25;
    if (this.setPlan({ projection: next }, 'soon')) {
      this.emitState();
      this.announcePlan('', 'projection');
    }
  }

  /* ----------------------------------------------------------------- speech */

  private updateAria() {
    this.canvas.setAttribute('aria-valuenow', String(this.plan.projection));
    this.canvas.setAttribute('aria-valuetext', spokenProjection(this.plan.projection));
  }

  private announceTimer = 0;
  private announce(text: string) {
    clearTimeout(this.announceTimer);
    // Short delay so held keys produce one announcement, not a queue.
    this.announceTimer = window.setTimeout(() => { this.live.textContent = text; }, 160);
  }

  private announcePlan(prefix: string, only?: 'projection' | 'jaw') {
    const p = this.plan;
    const parts = [];
    if (only !== 'jaw') parts.push(`Projection ${spokenProjection(p.projection)}.`);
    if (only !== 'projection') {
      if (only === 'jaw' || p.jaw !== 0) parts.push(`Jaw width ${p.jaw === 0 ? 'neutral' : `${p.jaw > 0 ? 'plus' : 'minus'} ${fmtNum(Math.abs(p.jaw))} millimetres per side`}.`);
      if (!only) parts.push(p.cleft ? 'Chin cleft on.' : 'Chin cleft off.');
    }
    this.announce(prefix + parts.join(' '));
  }

  /* ------------------------------------------------------------------- loop */

  invalidate = () => {
    if (this.raf || this.disposed || this.contextLost || !this.parts) return;
    if (!this.onScreen || document.hidden) return;
    this.raf = requestAnimationFrame((t) => {
      this.raf = 0;
      const dt = this.last ? Math.min(0.05, (t - this.last) / 1000) : 1 / 60;
      this.last = t;
      if (this.renderFrame(dt)) this.invalidate();
      else this.last = 0;
    });
  };

  /** Draw one frame. Returns true while anything is still moving. */
  private renderFrame(dt: number): boolean {
    const t0 = performance.now();
    let moving = false;
    for (const s of [this.projection, this.cleft, this.jaw, this.skin, this.bone, this.reveal]) moving = s.step(dt) || moving;
    const active = this.drag?.id ?? null;
    for (const id of HANDLE_IDS) {
      const e = this.emphasis[id];
      e.target = id === active || id === this.hovered || (id === 'pogonion' && this.focused && !this.hovered) ? 1 : 0;
      moving = e.step(dt) || moving;
    }
    moving = this.pendulum.step(dt, this.camera, this.controls) || moving;
    moving = this.controls.update(dt) || moving;
    if (this.drag) moving = true;

    this.influences(this.projection.value, this.cleft.value, this.jaw.value, this.boneMorph);
    for (let i = 0; i < 4; i++) this.skinMorph[i] = this.boneMorph[i];
    this.face?.apply(this.boneMorph);

    const skinOpacity = this.skin.value;
    const su = this.skinMat.userData.uniforms;
    su.uOpacity.value = skinOpacity;
    this.camera.updateMatrixWorld();
    su.uCenterDepth.value = -this.headCentre.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
    // Material visibility, not mesh visibility: the bone's depth children must keep drawing.
    const showSkin = !this.face && skinOpacity > 0.004;
    this.skinMat.visible = showSkin;
    this.skinBackMat.visible = showSkin;
    this.face?.setOpacity(skinOpacity);

    // Bone and teeth fade together through opacity only. Flags never change, so nothing pops at any
    // value; the depth pass above keeps the faded bone a single clean layer.
    const boneOpacity = clamp(this.bone.value, 0, 1);
    for (const m of [this.mats[0], this.mats[1]]) {
      m.opacity = boneOpacity;
      m.visible = boneOpacity > 0.002;
    }

    const { height } = this.size();
    this.overlay!.update({
      camera: this.camera,
      viewportH: height,
      bone: this.boneMorph,
      skin: this.skinMorph,
      projection: this.projection.value,
      reveal: clamp(this.reveal.value, 0, 1),
      handlesVisible: this.handlesVisible,
      emphasis: Object.fromEntries(HANDLE_IDS.map((id) => [id, clamp(this.emphasis[id].value, 0, 1)])) as Record<HandleId, number>,
      pressed: this.pressed,
      cleft: clamp(this.cleft.value, 0, 1),
      showMidline: !this.face,
    });

    this.renderer.render(this.scene, this.camera);
    if (this.measureDirty && this.measureCb) {
      this.measureDirty = false;
      this.measureCb(this.measure());
    }
    this.stats.frames++;
    this.stats.cpuMs = this.stats.cpuMs * 0.9 + (performance.now() - t0) * 0.1;
    return moving;
  }

  /** Put the camera at an orbit angle (degrees). Used by the dev page for repeatable views. */
  view(azimuthDeg: number, polarDeg = 84, zoom = 1) {
    this.pendulum.stop();
    placeCamera(this.camera, this.distance / zoom, (azimuthDeg * Math.PI) / 180, (polarDeg * Math.PI) / 180);
    this.controls.update();
    this.invalidate();
  }

  /** PNG of the current view on the stage colour, with the readout. */
  async snapshot(): Promise<Blob> {
    if (!this.parts) return new Blob();
    this.renderFrame(0);
    const src = this.canvas;
    const out = document.createElement('canvas');
    out.width = src.width;
    out.height = src.height;
    const g = out.getContext('2d')!;
    const css = getComputedStyle(this.el);
    g.fillStyle = css.getPropertyValue('--surface').trim() || '#151D1A';
    g.fillRect(0, 0, out.width, out.height);
    g.drawImage(src, 0, 0); // same task as the render, so the drawing buffer is intact
    const k = out.width / Math.max(1, src.clientWidth);
    const m = this.measure();
    g.fillStyle = css.getPropertyValue('--text').trim() || '#E6EBE7';
    g.font = `500 ${Math.round(13 * k)}px "Geist Mono", ui-monospace, monospace`;
    const lines = [
      `Projection ${signedMm(m.projectionMm ?? 0)}${m.cleft ? '   Chin cleft' : ''}${m.jawWidthMm ? `   Jaw width ${signedMm(m.jawWidthMm)} per side` : ''}`,
      `Pogonion ${m.pogonionMm.toFixed(1)} mm   Labiomental ${m.labiomentalDeg.toFixed(1)}°`,
    ];
    lines.forEach((l, i) => g.fillText(l, 24 * k, out.height - (24 + (lines.length - 1 - i) * 20) * k));
    return new Promise((res) => out.toBlob((b) => res(b ?? new Blob()), 'image/png'));
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.commitTimer);
    clearTimeout(this.announceTimer);
    for (const id of this.timers) clearTimeout(id);
    for (const off of this.listeners) off();
    this.controls?.dispose();
    this.face?.dispose();
    this.overlay?.dispose();
    this.parts?.root.traverse((o) => (o as Mesh).geometry?.dispose());
    for (const m of [...this.mats, this.skinMat, this.skinBackMat, this.depthMat]) disposeMaterial(m);
    this.lighting.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
    this.live.remove();
  }
}

/* -------------------------------------------------------------------- utils */

function readPalette(el: HTMLElement): Palette {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const light = css.colorScheme.includes('light') && !css.colorScheme.includes('dark');
  return {
    coral: v('--coral', '#F0714F'),
    green: v('--green-text', '#5BAF95'),
    muted: v('--muted', '#8C9A93'),
    text: v('--text', '#E6EBE7'),
    ink: v('--bg', '#0E1412'),
    light,
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fmtNum = (v: number) => String(Math.round(v * 100) / 100);
const signedMm = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} mm`;

function spokenProjection(mm: number) {
  if (mm === 0) return 'neutral';
  return `${mm > 0 ? 'plus' : 'minus'} ${fmtNum(Math.abs(mm))} millimetres`;
}
