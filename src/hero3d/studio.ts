// The studio: scene, render-on-demand loop, plan state with springs, and the
// direct-manipulation handles. index.ts wraps it in the public Hero contract.

import { Group, Mesh, PerspectiveCamera, Scene, Vector2, Vector3, type WebGLRenderer } from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  ADVANCE_MM, KEY_MM, LABIOMENTAL_BASE_DEG, POGONION_BASE_MM, RETRACT_MM, labiomentalRaw, readAnatomy, type Anatomy,
} from './anatomy';
import { AXES, CLEFT_KEY_MM, CLEFT_ON_MM, History, NEUTRAL, PROJECTION_MAX, PROJECTION_MIN, RANGE, type Axis, type Plan } from './history';
import { loadHead, type HeadParts } from './loader';
import { boneMaterial, depthOnlyMaterial, disposeMaterial, enamelMaterial, shellMaterial } from './materials';
import { createOrbit, Pendulum, placeCamera, setDistanceLimits } from './orbit';
import { HANDLE_IDS, Overlay, type HandleId, type Palette } from './overlay';
import { Spring, rubberband } from './springs';
import { FOV, Lighting, createRenderer, frame, isSoftwareRenderer } from './stage';
import type { Measure, PlanState, Selection } from './index';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

type MoveId = Exclude<HandleId, 'cleft'>;
/** Each movable handle drives three axes: forward, vertical, sideways (in that order). The two gonions share theirs: they move as a mirrored pair. */
const HANDLE_AXES: Record<MoveId, [Axis, Axis, Axis]> = {
  pogonion: ['projection', 'height', 'shift'],
  gonionL: ['gz', 'gy', 'gx'],
  gonionR: ['gz', 'gy', 'gx'],
};
const isMove = (id: HandleId | null): id is MoveId => !!id && id !== 'cleft';
const selectionOf = (id: HandleId): Selection => (id === 'cleft' ? 'cleft' : id === 'pogonion' ? 'pogonion' : 'gonion');
const SELECTION_NAME: Record<Exclude<Selection, null>, string> = { pogonion: 'Chin', gonion: 'Gonions', cleft: 'Chin cleft' };

type Drag = {
  id: HandleId;
  pointerId: number;
  start: Vector2;
  axes: Axis[];
  startValues: number[];
  /** pseudo-inverse of the handle's screen Jacobian: mm per pixel, one row per axis */
  pinv: [number, number][];
  moved: boolean;
  samples: { t: number; v: number[] }[];
};


export class Studio {
  readonly renderer: WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV, 1, 0.01, 5);
  private controls!: OrbitControls;
  private lighting = new Lighting(this.scene);
  private live: HTMLElement;
  private help: HTMLElement;
  private proxies: Record<'gonionR' | 'gonionL', HTMLElement>;
  private parts: HeadParts | null = null;
  private anatomy: Anatomy | null = null;
  private overlay: Overlay | null = null;
  private skinMat = shellMaterial({ layer: 'near' });
  private skinBackMat = shellMaterial({ layer: 'far', uniforms: this.skinMat.userData.uniforms });
  private headCentre = new Vector3(0, 0, 0.01);
  private depthMat = depthOnlyMaterial();
  private mats = [boneMaterial(), enamelMaterial()];
  private boneMorph: number[] = [];
  private skinMorph: number[] = [];
  /** skin morph index for each bone morph index */
  private skinMap: number[] = [];
  private morphIndex: Record<string, number> = {};
  private labiomental0 = 0;
  /** world displacement per mm of each axis, at each handle */
  private dirs = { pogonion: {}, gonionL: {}, gonionR: {} } as Record<MoveId, Partial<Record<Axis, Vector3>>>;
  private retractDir = new Vector3(0, 0, 0.001);

  // Plan and motion.
  plan: Plan = { ...NEUTRAL };
  private history = new History();
  private springs = Object.fromEntries(AXES.map((k) => [k,
    k === 'cleft' ? new Spring(0, 0.72, 0.5, 1e-3) : new Spring(0, k === 'projection' ? 0.78 : 0.8, k === 'projection' ? 0.42 : 0.45, 1e-3)])) as Record<Axis, Spring>;
  private selected: Selection = null;
  private selectCb: ((s: Selection) => void) | null = null;
  /** a press on empty space: a tap there (not an orbit) clears the selection */
  private tap: { pointerId: number; at: Vector2 } | null = null;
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
  /** the handle that has keyboard focus (the canvas is the pogonion) */
  private focusedHandle: MoveId | null = null;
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
    this.help = document.createElement('p');
    this.help.id = `hero-keys-${Math.random().toString(36).slice(2, 8)}`;
    this.help.textContent = 'Left and right arrows move it forward and back, up and down arrows move it up and down, and Page Up and Page Down move it sideways. Hold Shift for quarter millimetres. Home returns it to neutral. C toggles the chin cleft. Enter selects it for the sliders in the planning panel, and Escape clears the selection.';
    for (const p of [this.live, this.help]) {
      Object.assign(p.style, {
        position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap', margin: '0',
      });
    }
    this.proxies = { gonionR: this.makeProxy('gonionR'), gonionL: this.makeProxy('gonionL') };
    this.setupCanvas();
    this.ready = this.load();
  }

  /* ------------------------------------------------------------------ setup */

  private setupCanvas() {
    const c = this.canvas;
    c.tabIndex = 0;
    c.setAttribute('role', 'slider');
    c.setAttribute('aria-roledescription', 'chin handle');
    c.setAttribute('aria-label', 'Chin projection, height and shift');
    c.setAttribute('aria-valuemin', String(PROJECTION_MIN));
    c.setAttribute('aria-valuemax', String(PROJECTION_MAX));
    c.setAttribute('aria-keyshortcuts', 'C Enter Escape');
    c.setAttribute('aria-describedby', this.help.id);
    c.style.outlineOffset = '-3px';
    c.style.opacity = '0';
    c.style.transition = reducedMotion.matches ? 'opacity 150ms linear' : 'opacity 700ms cubic-bezier(0.16, 1, 0.3, 1)';
    this.updateAria();
  }

  /** A focusable stand-in for a gonion ring, kept over the ring on screen; the pointer passes through it. */
  private makeProxy(id: 'gonionR' | 'gonionL') {
    const p = document.createElement('div');
    p.className = 'handle-key';
    p.tabIndex = 0;
    p.setAttribute('role', 'slider');
    p.setAttribute('aria-roledescription', 'jaw angle handle');
    p.setAttribute('aria-label', id === 'gonionL' ? 'Left gonion, moves both gonions' : 'Right gonion, moves both gonions');
    const [lo, hi] = RANGE.gx;
    p.setAttribute('aria-valuemin', String(lo));
    p.setAttribute('aria-valuemax', String(hi));
    p.setAttribute('aria-keyshortcuts', 'C Enter Escape');
    p.setAttribute('aria-describedby', this.help.id);
    p.hidden = true;
    return p;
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
    const skinIx = parts.skin.morphTargetDictionary!;
    for (const [name, i] of Object.entries(this.morphIndex)) this.skinMap[i] = skinIx[name];
    // The lower teeth ride on the mandible: same keys in the same order, so they share its influences.
    const lower = parts.teeth[1];
    const teethIx = lower.morphTargetDictionary ?? {};
    if (Object.entries(this.morphIndex).every(([n, i]) => teethIx[n] === i)) lower.morphTargetInfluences = this.boneMorph;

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
    this.readDirs(anatomy);
    this.labiomental0 = labiomentalRaw(anatomy, this.skinInfluences(this.influences(NEUTRAL)));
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
    this.el.append(this.canvas, this.proxies.gonionR, this.proxies.gonionL, this.live, this.help);
    this.el.dataset.ready = 'true';
    requestAnimationFrame(() => { this.canvas.style.opacity = '1'; });

    // Entry: bone first, the soft tissue a beat later, then the plan marks.
    const instant = reducedMotion.matches;
    const later = (ms: number, fn: () => void) => (instant ? fn() : this.later(ms, fn));
    later(250, () => { this.skinEntered = true; this.skin.target = this.skinTarget; this.invalidate(); });
    later(650, () => { this.reveal.target = 1; this.invalidate(); });
    if (instant) { this.skinEntered = true; this.skin.set(this.skinTarget); this.reveal.set(1); }
    // The idle swing keeps the render loop running, so it never starts without a GPU (every frame would
    // saturate the main thread) and it always stops after a few seconds to save battery.
    if (isSoftwareRenderer(this.renderer)) this.pendulum.stop();
    else later(10000, () => this.pendulum.stop());
    this.measureDirty = true;
    this.invalidate();
  }

  /** Per-mm world displacement of every axis at its handle, read off the shape keys. */
  private readDirs(a: Anatomy) {
    const at = (key: string, v: number, mm: number) => {
      const d = a.bone.delta(key)!;
      return new Vector3(d[v * 3], d[v * 3 + 1], d[v * 3 + 2]).divideScalar(mm);
    };
    this.dirs.pogonion = {
      projection: a.advanceDir.clone(), height: at('ChinHeight', a.pogonion, KEY_MM), shift: at('ChinShift', a.pogonion, KEY_MM),
    };
    this.retractDir = at('Retract', a.pogonion, RETRACT_MM).negate(); // per mm of projection, which is negative here
    const [r, l] = a.gonion;
    this.dirs.gonionL = { gx: at('GonionL_X', l, KEY_MM), gy: at('GonionL_Y', l, KEY_MM), gz: at('GonionL_Z', l, KEY_MM) };
    this.dirs.gonionR = { gx: at('GonionR_X', r, KEY_MM), gy: at('GonionR_Y', r, KEY_MM), gz: at('GonionR_Z', r, KEY_MM) };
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
    this.on(c, 'keydown', (e: KeyboardEvent) => this.keyDown('pogonion', e));
    this.on(c, 'focus', () => this.setFocus('pogonion'));
    this.on(c, 'blur', () => this.setFocus(null));
    for (const id of ['gonionR', 'gonionL'] as const) {
      const p = this.proxies[id];
      this.on(p, 'keydown', (e: KeyboardEvent) => this.keyDown(id, e));
      this.on(p, 'focus', () => this.setFocus(id));
      this.on(p, 'blur', () => this.setFocus(null));
    }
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

  private setFocus(id: MoveId | null) {
    this.focusedHandle = id;
    if (id) this.stopIdle();
    this.invalidate();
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
  }

  /* --------------------------------------------------------------- the plan */

  /** Morph influences, in the mandible's morph order, for a set of axis values. */
  private influences(v: Plan, out: number[] = new Array(Object.keys(this.morphIndex).length).fill(0)) {
    const ix = this.morphIndex;
    const put = (k: string, x: number) => { if (ix[k] !== undefined) out[ix[k]] = x; };
    put('Advance', Math.max(0, v.projection) / ADVANCE_MM);
    put('Retract', Math.max(0, -v.projection) / RETRACT_MM);
    put('Cleft', v.cleft / CLEFT_KEY_MM);
    put('ChinHeight', v.height / KEY_MM);
    put('ChinShift', v.shift / KEY_MM);
    // The pair is mirrored: each side's X key already points outward, so both take the same value.
    for (const side of ['L', 'R']) {
      put(`Gonion${side}_X`, v.gx / KEY_MM); put(`Gonion${side}_Y`, v.gy / KEY_MM); put(`Gonion${side}_Z`, v.gz / KEY_MM);
    }
    return out;
  }

  private skinInfluences(bone: ArrayLike<number>, out: number[] = []) {
    for (let i = 0; i < bone.length; i++) out[this.skinMap[i] ?? i] = bone[i];
    return out;
  }

  private springValues(): Plan {
    const v = {} as Plan;
    for (const k of AXES) v[k] = this.springs[k].value;
    return v;
  }

  /** Change the plan. `commit`: 'now' records an undo step, 'soon' after input settles. */
  setPlan(next: Partial<Plan>, commit: 'now' | 'soon' | 'no' = 'now', animate = true) {
    const p = { ...this.plan, ...next };
    for (const k of AXES) p[k] = clamp(p[k], RANGE[k][0], RANGE[k][1]);
    const changed = AXES.some((k) => p[k] !== this.plan[k]);
    this.plan = p;
    const instant = !animate || reducedMotion.matches;
    for (const k of AXES) {
      if (instant) this.springs[k].set(p[k]); else this.springs[k].target = p[k];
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

  undo() { const p = this.history.undo(this.plan); if (p) { this.setPlan(p, 'no'); this.emitState(); this.announce(`Undone. ${this.summary()}`); } }
  redo() { const p = this.history.redo(); if (p) { this.setPlan(p, 'no'); this.emitState(); this.announce(`Redone. ${this.summary()}`); } }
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
    const p = this.plan;
    this.stateCb?.({
      projectionMm: p.projection, heightMm: p.height, shiftMm: p.shift, cleft: p.cleft > 0, cleftMm: p.cleft,
      gonion: { x: p.gx, y: p.gy, z: p.gz },
    });
  }

  onSelect(cb: (s: Selection) => void) {
    this.selectCb = cb;
  }

  /** Select a handle for the panel's sliders (the gonion pair is one), or nothing. */
  select(sel: Selection) {
    if (sel === this.selected) return;
    this.selected = sel;
    this.selectCb?.(sel);
    this.announce(sel ? `${SELECTION_NAME[sel]} selected. The sliders for it are in the planning panel.` : 'Nothing selected.');
    this.invalidate();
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

  /** Bigonial width in mm for a set of bone influences. */
  private bigonial(infl: ArrayLike<number>) {
    const a = this.anatomy!;
    const r = a.bone.vertex(a.gonion[0], infl, new Vector3()), l = a.bone.vertex(a.gonion[1], infl, new Vector3());
    return (l.x - r.x) * 1000;
  }

  /** The plan's measurements. Reported for the planned (target) position, so mirrored controls never chase the spring. */
  measure(): Measure {
    const p = this.plan;
    let lab = LABIOMENTAL_BASE_DEG - p.projection * 1.4;
    let bigonialMm: number | undefined;
    if (this.anatomy) {
      const infl = this.influences(p);
      const raw = labiomentalRaw(this.anatomy, this.skinInfluences(infl));
      lab = LABIOMENTAL_BASE_DEG + (raw - this.labiomental0);
      bigonialMm = Math.round(this.bigonial(infl) * 10) / 10;
    }
    return {
      pogonionMm: POGONION_BASE_MM + p.projection,
      labiomentalDeg: Math.round(lab * 10) / 10,
      projectionMm: p.projection,
      cleft: p.cleft > 0,
      heightMm: p.height,
      shiftMm: p.shift,
      bigonialMm,
    };
  }

  /* ------------------------------------------------------------------ input */

  private stopIdle = () => {
    this.pendulum.stop();
  };

  private local(e: PointerEvent | MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    return new Vector2(e.clientX - r.left, e.clientY - r.top);
  }

  private toScreen(p: Vector3, r = this.canvas.getBoundingClientRect()) {
    const v = p.clone().project(this.camera);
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

  /** Screen pixels per mm of an axis at a handle. */
  private screenPerMm(id: MoveId, axis: Axis) {
    const at = this.overlay!.handles[id].at;
    const r = this.canvas.getBoundingClientRect();
    return this.toScreen(at.clone().add(this.dirs[id][axis]!), r).sub(this.toScreen(at, r));
  }

  private pointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    this.stopIdle();
    const at = this.local(e);
    const id = this.hit(at, e.pointerType !== 'mouse');
    this.tap = id ? null : { pointerId: e.pointerId, at };
    if (!id || !this.overlay || !this.anatomy) return;
    // The handle owns this pointer: orbit must not start.
    e.stopImmediatePropagation();
    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    // Keyboard follows the handle in hand.
    const focusEl = id === 'gonionL' || id === 'gonionR' ? this.proxies[id] : this.canvas;
    focusEl.focus({ preventScroll: true });
    this.controls.enabled = false;
    this.pressed = id;
    this.setHover(id);
    this.canvas.style.cursor = id === 'cleft' ? 'pointer' : 'grabbing';

    // The handle follows the pointer in the screen plane: the three axes' screen
    // vectors form a 2 x 3 Jacobian J, and the minimum-norm solution J^T (J J^T)^-1
    // maps a pixel offset to millimetres on each axis. Axes seen end-on (forward in
    // a front view, sideways in a profile) get almost nothing, as they should.
    const axes = isMove(id) ? [...HANDLE_AXES[id]] : [];
    const J = axes.map((k) => this.screenPerMm(id as MoveId, k));
    let a = 0.25, b = 0, d = 0.25; // a small ridge keeps the inverse finite
    for (const s of J) { a += s.x * s.x; b += s.x * s.y; d += s.y * s.y; }
    const det = a * d - b * b;
    const inv = [d / det, -b / det, -b / det, a / det];
    const pinv = J.map((s) => [s.x * inv[0] + s.y * inv[2], s.x * inv[1] + s.y * inv[3]] as [number, number]);
    this.drag = {
      id, pointerId: e.pointerId, start: at, axes, pinv, moved: false, samples: [],
      startValues: axes.map((k) => this.springs[k].value),
    };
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
    const off = at.clone().sub(d.start);
    if (off.length() > 3) d.moved = true;
    if (d.id === 'cleft') return;
    const next: Partial<Plan> = {};
    const raw = d.axes.map((k, i) => {
      const v = rubberband(d.startValues[i] + d.pinv[i][0] * off.x + d.pinv[i][1] * off.y, RANGE[k][0], RANGE[k][1], 5);
      next[k] = clamp(v, RANGE[k][0], RANGE[k][1]);
      return v;
    });
    d.samples.push({ t: performance.now(), v: raw });
    while (d.samples.length > 2 && d.samples[d.samples.length - 1].t - d.samples[0].t > 100) d.samples.shift();
    this.setPlan(next, 'no', false);
    d.axes.forEach((k, i) => this.springs[k].set(raw[i])); // 1:1 under the pointer, past the soft end too
    this.emitState(); // the panel's sliders follow live
  }

  private pointerUp(e: PointerEvent, cancelled = false) {
    const t = this.tap;
    if (t && t.pointerId === e.pointerId) {
      this.tap = null;
      if (!cancelled && this.local(e).distanceTo(t.at) < 5) this.select(null); // a tap on empty space
    }
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    if (!cancelled && !d.moved) {
      // A click on a ring selects it for the sliders; on the chin cleft it also turns the chin cleft on.
      this.select(selectionOf(d.id));
      if (d.id === 'cleft' && this.plan.cleft === 0) this.toggleCleft();
    }
    this.endDrag(!cancelled && d.moved);
  }

  /** Finish a drag: project the release velocity, snap to 0.5 mm, hand the velocity to the springs. */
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
    const dt = s.length > 1 ? Math.max(16, s[s.length - 1].t - s[0].t) : 0;
    const next: Partial<Plan> = {};
    const vel = d.axes.map((k, i) => {
      const v = withMomentum && dt ? ((s[s.length - 1].v[i] - s[0].v[i]) / dt) * 1000 : 0;
      // Apple's deceleration projection (rate 0.99), capped so a flick carries on a little, not to the end stop.
      next[k] = Math.round((this.springs[k].value + clamp(v * 0.099, -3, 3)) * 2) / 2;
      return v;
    });
    this.setPlan(next, 'now');
    this.emitState();
    if (!reducedMotion.matches) d.axes.forEach((k, i) => { this.springs[k].velocity = vel[i]; });
    if (d.moved && isMove(d.id)) this.announce(this.handleSummary(d.id));
  }

  private toggleCleft() {
    this.setPlan({ cleft: this.plan.cleft > 0 ? 0 : CLEFT_ON_MM }, 'now');
    this.emitState();
    this.announce(this.plan.cleft > 0 ? 'Chin cleft on.' : 'Chin cleft off.');
  }

  private keyDown(id: MoveId, e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const step = e.shiftKey ? 0.25 : 1;
    const [fwd, vert, side] = HANDLE_AXES[id];
    // Left and right follow the screen: the arrow that points the way the face looks moves it forward.
    const fx = this.overlay ? this.screenPerMm(id, fwd).x : 1;
    const facing = Math.abs(fx) < 0.5 ? 1 : Math.sign(fx);
    // Chin height counts lengthening as positive, so up shortens it.
    const up = id === 'pogonion' ? -1 : 1;
    const next: Partial<Plan> = {};
    let axis: Axis | null = null;
    switch (e.key) {
      case 'ArrowRight': axis = fwd; next[fwd] = this.plan[fwd] + step * facing; break;
      case 'ArrowLeft': axis = fwd; next[fwd] = this.plan[fwd] - step * facing; break;
      case 'ArrowUp': axis = vert; next[vert] = this.plan[vert] + step * up; break;
      case 'ArrowDown': axis = vert; next[vert] = this.plan[vert] - step * up; break;
      case 'PageUp': axis = side; next[side] = this.plan[side] + step; break;
      case 'PageDown': axis = side; next[side] = this.plan[side] - step; break;
      case 'Home': for (const k of HANDLE_AXES[id]) next[k] = 0; break;
      case 'c': case 'C': this.toggleCleft(); e.preventDefault(); this.stopIdle(); return;
      case 'Enter': case ' ': this.select(selectionOf(id)); e.preventDefault(); return;
      case 'Escape': if (this.selected) { this.select(null); e.preventDefault(); } return;
      default: return;
    }
    e.preventDefault();
    this.stopIdle();
    // Keep quarter-millimetre steps on the grid even after a fractional drag.
    if (axis) next[axis] = Math.round(next[axis]! / 0.25) * 0.25;
    if (this.setPlan(next, 'soon')) {
      this.emitState();
      this.announce(this.handleSummary(id));
    }
  }

  /* ----------------------------------------------------------------- speech */

  private updateAria() {
    const p = this.plan;
    this.canvas.setAttribute('aria-valuenow', String(p.projection));
    this.canvas.setAttribute('aria-valuetext', this.handleSummary('pogonion'));
    for (const id of ['gonionR', 'gonionL'] as const) {
      const el = this.proxies[id];
      el.setAttribute('aria-valuenow', String(p.gx));
      el.setAttribute('aria-valuetext', this.handleSummary(id));
    }
  }

  private handleSummary(id: MoveId) {
    const p = this.plan;
    if (id === 'pogonion') {
      return `Projection ${spoken(p.projection, 'plus', 'minus')}, height ${spoken(p.height, 'plus', 'minus')}, shift ${spoken(p.shift, 'left', 'right')}.`;
    }
    const w = this.anatomy ? `, bigonial width ${fmtNum(Math.round(this.bigonial(this.influences(p)) * 10) / 10)} millimetres` : '';
    return `Both gonions ${spoken(p.gx, 'out', 'in')}, ${spoken(p.gy, 'up', 'down')}, ${spoken(p.gz, 'forward', 'back')}${w}.`;
  }

  private summary() {
    const c = this.plan.cleft;
    return `${this.handleSummary('pogonion')} ${this.handleSummary('gonionL')} ${c > 0 ? `Chin cleft ${fmtNum(c)} millimetres deep.` : 'Chin cleft off.'}`;
  }

  private announceTimer = 0;
  private announce(text: string) {
    clearTimeout(this.announceTimer);
    // Short delay so held keys produce one announcement, not a queue.
    this.announceTimer = window.setTimeout(() => { this.live.textContent = text; }, 160);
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
    for (const s of [...Object.values(this.springs), this.skin, this.bone, this.reveal]) moving = s.step(dt) || moving;
    const active = this.drag?.id ?? null;
    const selected = HANDLE_IDS.filter((id) => this.selected && selectionOf(id) === this.selected);
    for (const id of HANDLE_IDS) {
      const e = this.emphasis[id];
      e.target = id === active || id === this.hovered || selected.includes(id) || (id === this.focusedHandle && !this.hovered) ? 1 : 0;
      moving = e.step(dt) || moving;
    }
    moving = this.pendulum.step(dt, this.camera, this.controls) || moving;
    moving = this.controls.update(dt) || moving;
    if (this.drag) moving = true;

    const v = this.springValues();
    this.influences(v, this.boneMorph);
    this.skinInfluences(this.boneMorph, this.skinMorph);

    const skinOpacity = this.skin.value;
    const su = this.skinMat.userData.uniforms;
    su.uOpacity.value = skinOpacity;
    this.camera.updateMatrixWorld();
    su.uCenterDepth.value = -this.headCentre.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
    // Material visibility, not mesh visibility: the bone's depth children must keep drawing.
    const showSkin = skinOpacity > 0.004;
    this.skinMat.visible = showSkin;
    this.skinBackMat.visible = showSkin;

    // Bone and teeth fade together through opacity only. Flags never change, so nothing pops at any
    // value; the depth pass above keeps the faded bone a single clean layer.
    const boneOpacity = clamp(this.bone.value, 0, 1);
    for (const m of [this.mats[0], this.mats[1]]) {
      m.opacity = boneOpacity;
      m.visible = boneOpacity > 0.002;
    }

    // The chin block's displacement, for the moved cut line.
    const block = new Vector3()
      .addScaledVector(v.projection >= 0 ? this.dirs.pogonion.projection! : this.retractDir, v.projection)
      .addScaledVector(this.dirs.pogonion.height!, v.height)
      .addScaledVector(this.dirs.pogonion.shift!, v.shift);

    const { height } = this.size();
    this.overlay!.update({
      camera: this.camera,
      viewportH: height,
      bone: this.boneMorph,
      skin: this.skinMorph,
      projection: v.projection,
      block,
      reveal: clamp(this.reveal.value, 0, 1),
      handlesVisible: this.handlesVisible,
      emphasis: Object.fromEntries(HANDLE_IDS.map((id) => [id, clamp(this.emphasis[id].value, 0, 1)])) as Record<HandleId, number>,
      pressed: this.pressed,
      selected,
      cleft: clamp(this.springs.cleft.value / CLEFT_ON_MM, 0, 1),
      showMidline: true,
    });
    this.placeProxies();

    this.renderer.render(this.scene, this.camera);
    if (this.measureDirty && this.measureCb) {
      this.measureDirty = false;
      this.measureCb(this.measure());
    }
    this.stats.frames++;
    this.stats.cpuMs = this.stats.cpuMs * 0.9 + (performance.now() - t0) * 0.1;
    return moving;
  }

  /** Keep each gonion's focus target over its ring, so the focus outline lands on the handle. */
  private placeProxies() {
    const show = this.handlesVisible && this.reveal.value > 0.5;
    const r = this.canvas.getBoundingClientRect();
    for (const id of ['gonionR', 'gonionL'] as const) {
      const el = this.proxies[id];
      if (el.hidden === show) el.hidden = !show;
      if (!show) continue;
      const s = this.toScreen(this.overlay!.handles[id].at, r);
      el.style.transform = `translate(${(s.x - 22).toFixed(1)}px, ${(s.y - 22).toFixed(1)}px)`;
    }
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
      `Projection ${signedMm(m.projectionMm ?? 0)}   Height ${signedMm(m.heightMm ?? 0)}   Shift ${signedMm(m.shiftMm ?? 0)}${m.cleft ? '   Chin cleft' : ''}`,
      `Pogonion ${m.pogonionMm.toFixed(1)} mm   Labiomental ${m.labiomentalDeg.toFixed(1)}°${m.bigonialMm ? `   Bigonial ${m.bigonialMm.toFixed(1)} mm` : ''}`,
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
    this.overlay?.dispose();
    this.parts?.root.traverse((o) => (o as Mesh).geometry?.dispose());
    for (const m of [...this.mats, this.skinMat, this.skinBackMat, this.depthMat]) disposeMaterial(m);
    this.lighting.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    for (const el of [this.canvas, this.live, this.help, this.proxies.gonionR, this.proxies.gonionL]) el.remove();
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

/** "plus 2 millimetres", "left 1.5 millimetres", or "neutral". */
function spoken(mm: number, pos: string, neg: string) {
  if (mm === 0) return 'neutral';
  const n = fmtNum(Math.abs(mm));
  return `${mm > 0 ? pos : neg} ${n} ${n === '1' ? 'millimetre' : 'millimetres'}`;
}
