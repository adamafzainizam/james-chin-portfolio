// The planning overlay, drawn in 3D the way a surgeon marks up a plan:
// - the osteotomy as a dashed cut line on the outer cortex of the mandible,
//   with the moved chin block's edge and its step drawn once it moves;
// - a caliper from the neutral pogonion to the current one;
// - a millimetre ruler on the facial axis below the chin;
// - the midsagittal line on the skin;
// - handle rings on the pogonion, both gonial angles, and a callout for the
//   chin cleft;
// - the bigonial width between the two jaw angles while either is in hand or moved.
// Lines are Line2/LineMaterial, so widths are in CSS pixels at any DPR.

import {
  CircleGeometry, Color, Group, Mesh, MeshBasicMaterial, type PerspectiveCamera, Vector2, Vector3,
} from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { Anatomy } from './anatomy';
import { Label } from './labels';
import { evalCurve } from './surface';

export type HandleId = 'pogonion' | 'gonionR' | 'gonionL' | 'cleft';
export const HANDLE_IDS: HandleId[] = ['pogonion', 'gonionR', 'gonionL', 'cleft'];

export type Palette = { coral: string; ink: string; muted: string; green: string; text: string; light: boolean };

const RULER_MIN = -12, RULER_MAX = 16;
const LIFT = 0.0006; // lines sit 0.6 mm off the surface they are drawn on
const CHIN_KEYS = ['Advance', 'Retract', 'ChinHeight', 'ChinShift'];

type LineKind = Line2 | LineSegments2;

function lineMat(color: string, width: number, extra: Partial<LineMaterial> = {}) {
  const m = new LineMaterial({ color: new Color(color), linewidth: width, transparent: true, worldUnits: false });
  Object.assign(m, extra);
  return m;
}

/** Overwrite a line's vertices in place (setPositions would leak GPU buffers). */
function writeLine(line: LineKind, xyz: Float32Array, strip: boolean) {
  const geo = line.geometry as LineSegmentsGeometry;
  const start = geo.attributes.instanceStart as unknown as { data: { array: Float32Array; needsUpdate: boolean } };
  const arr = start.data.array;
  if (strip) {
    const n = xyz.length / 3 - 1;
    for (let i = 0; i < n; i++) {
      arr.set(xyz.subarray(i * 3, i * 3 + 6), i * 6);
    }
  } else {
    arr.set(xyz.subarray(0, arr.length));
  }
  start.data.needsUpdate = true;
  const dist = geo.attributes.instanceDistanceStart as unknown as { data: { array: Float32Array; needsUpdate: boolean } } | undefined;
  if (dist) {
    const d = dist.data.array;
    let acc = 0;
    for (let i = 0; i < d.length / 2; i++) {
      const o = i * 6;
      const len = Math.hypot(arr[o + 3] - arr[o], arr[o + 4] - arr[o + 1], arr[o + 5] - arr[o + 2]);
      d[i * 2] = acc;
      acc += len;
      d[i * 2 + 1] = acc;
    }
    dist.data.needsUpdate = true;
  }
}

function makeStrip(points: number, mat: LineMaterial, dashed = false) {
  const g = new LineGeometry();
  g.setPositions(new Float32Array(Math.max(2, points) * 3));
  const l = new Line2(g, mat);
  if (dashed) l.computeLineDistances();
  l.frustumCulled = false;
  return l;
}

function makeSegments(count: number, mat: LineMaterial) {
  const g = new LineSegmentsGeometry();
  g.setPositions(new Float32Array(Math.max(1, count) * 6));
  const l = new LineSegments2(g, mat);
  l.frustumCulled = false;
  return l;
}

/** A unit ring in the XY plane, billboarded and scaled to pixels each frame. */
class HandleRing {
  readonly group = new Group();
  readonly ring: Line2;
  readonly fill: Mesh<CircleGeometry, MeshBasicMaterial>;
  readonly label: Label;
  /** world position of the ring centre */
  readonly at = new Vector3();
  /** visible radius in CSS px, before hover growth */
  constructor(readonly id: HandleId, readonly radiusPx: number, palette: Palette, text: string) {
    const n = 48, xyz = new Float32Array((n + 1) * 3);
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      xyz[i * 3] = Math.cos(a); xyz[i * 3 + 1] = Math.sin(a);
    }
    const g = new LineGeometry();
    g.setPositions(xyz);
    this.ring = new Line2(g, lineMat(palette.coral, 1.5, { depthTest: false, depthWrite: false }));
    this.fill = new Mesh(new CircleGeometry(1, 40), new MeshBasicMaterial({
      color: new Color(palette.coral), transparent: true, opacity: 0, depthTest: false, depthWrite: false,
    }));
    this.ring.renderOrder = this.fill.renderOrder = 25;
    this.group.add(this.fill, this.ring);
    this.label = new Label(10, palette.coral, new Vector2(0, 0.5), 500);
    this.label.set(text);
  }
}

export interface OverlayFrame {
  camera: PerspectiveCamera;
  viewportH: number;
  /** current (spring) influences in morph order, for the bone and the skin */
  bone: ArrayLike<number>;
  skin: ArrayLike<number>;
  /** current projection in mm (spring value) */
  projection: number;
  /** current chin block displacement (world, metres) */
  block: Vector3;
  /** 0..1 overall overlay visibility */
  reveal: number;
  handlesVisible: boolean;
  /** per handle: 0..1 hover/active emphasis and whether it is pressed */
  emphasis: Record<HandleId, number>;
  pressed: HandleId | null;
  /** handles selected for the panel's sliders */
  selected: HandleId[];
  cleft: number;
  showMidline: boolean;
}

export class Overlay {
  readonly group = new Group();
  readonly handles: Record<HandleId, HandleRing>;
  private cut: Line2;
  private block: Line2;
  private steps: LineSegments2;
  private midline: Line2;
  private ticks: LineSegments2;
  private zeroRef: Line2;
  private caliper: LineSegments2;
  private leader: Line2;
  private bigonial: LineSegments2;
  private bigonialLabel: Label;
  private bigonial0 = 0;
  private rulerLabels: Label[] = [];
  private readout: Label;
  private buf: Float32Array;
  private midBuf: Float32Array;
  private neutralPog = new Vector3();
  private rulerY = 0;
  private stepIdx: number[] = [];
  private mats: LineMaterial[] = [];
  private lastKey = '';

  constructor(private a: Anatomy, private palette: Palette) {
    const P = palette;
    const coral = (w: number, x: Partial<LineMaterial> = {}) => this.track(lineMat(P.coral, w, x));

    this.buf = new Float32Array(Math.max(a.osteotomy.length, 2) * 3);
    this.midBuf = new Float32Array(Math.max(a.midline.length, 2) * 3);

    this.cut = makeStrip(a.osteotomy.length, coral(1.5, { dashed: true, dashSize: 0.0018, gapSize: 0.0011 }), true);
    this.block = makeStrip(a.osteotomy.length, coral(1.1, { opacity: 0 }));
    // Step markers: short connectors from the cut to the moved block edge.
    const n = a.osteotomy.length;
    for (const f of [0.08, 0.3, 0.5, 0.7, 0.92]) this.stepIdx.push(Math.round(f * (n - 1)));
    this.steps = makeSegments(this.stepIdx.length, coral(1, { opacity: 0 }));
    this.midline = makeStrip(a.midline.length, this.track(lineMat(P.green, 1, { dashed: true, dashSize: 0.003, gapSize: 0.002, opacity: 0.7 })), true);

    // Ruler on the facial axis (Z), in the midsagittal plane below the chin.
    a.bone.vertex(a.pogonion, [], this.neutralPog);
    this.rulerY = this.neutralPog.y - 0.03;
    const tickCount = RULER_MAX - RULER_MIN + 1;
    const ticks = new Float32Array(tickCount * 6 + 6);
    for (let mm = RULER_MIN, i = 0; mm <= RULER_MAX; mm++, i++) {
      const z = this.neutralPog.z + mm / 1000;
      const len = mm % 5 === 0 ? 0.0032 : 0.0016;
      ticks.set([0, this.rulerY, z, 0, this.rulerY + len, z], i * 6);
    }
    const z0 = this.neutralPog.z + RULER_MIN / 1000, z1 = this.neutralPog.z + RULER_MAX / 1000;
    ticks.set([0, this.rulerY, z0, 0, this.rulerY, z1], tickCount * 6);
    this.ticks = makeSegments(tickCount + 1, this.track(lineMat(P.muted, 1, { opacity: 0.9 })));
    writeLine(this.ticks, ticks, false);
    for (const mm of [RULER_MIN, 0, RULER_MAX]) {
      const l = new Label(10, P.muted, new Vector2(0.5, 1.15));
      l.set(mm === 0 ? '0' : mm > 0 ? `+${mm}` : `−${-mm}`);
      l.sprite.position.set(0, this.rulerY, this.neutralPog.z + mm / 1000);
      this.rulerLabels.push(l);
    }
    this.zeroRef = makeStrip(2, this.track(lineMat(P.muted, 1, { dashed: true, dashSize: 0.0015, gapSize: 0.0012, opacity: 0.8 })), true);
    writeLine(this.zeroRef, new Float32Array([0, this.neutralPog.y + 0.012, this.neutralPog.z, 0, this.rulerY, this.neutralPog.z]), true);
    // Caliper: the measured span plus an end tick at each side, and a caret on the ruler.
    this.caliper = makeSegments(4, coral(1.5));
    this.readout = new Label(11, P.coral, new Vector2(0, -0.25), 500);

    this.leader = makeStrip(2, coral(1, { opacity: 0.9 }));
    this.bigonial = makeSegments(3, coral(1, { opacity: 0, depthTest: false, depthWrite: false }));
    this.bigonialLabel = new Label(11, P.coral, new Vector2(0.5, -0.4), 500);
    this.bigonial0 = a.bigonialMm;
    this.handles = {
      pogonion: new HandleRing('pogonion', 11, P, 'POGONION'),
      gonionR: new HandleRing('gonionR', 9, P, 'GONION'),
      gonionL: new HandleRing('gonionL', 9, P, 'GONION'),
      cleft: new HandleRing('cleft', 7, P, 'CHIN CLEFT'),
    };
    for (const h of Object.values(this.handles)) this.mats.push(h.ring.material);

    this.group.add(this.cut, this.block, this.steps, this.midline, this.ticks, this.zeroRef, this.caliper, this.leader, this.bigonial, this.readout.sprite, this.bigonialLabel.sprite);
    for (const l of this.rulerLabels) this.group.add(l.sprite);
    for (const h of Object.values(this.handles)) this.group.add(h.group, h.label.sprite);
    for (const o of [this.cut, this.block, this.steps, this.midline, this.ticks, this.zeroRef, this.caliper, this.leader, this.bigonial]) o.renderOrder = 20;
  }

  private track(m: LineMaterial) {
    this.mats.push(m);
    return m;
  }

  /** The neutral pogonion, origin of the ruler and the caliper. */
  get origin() { return this.neutralPog; }

  setPalette(p: Palette) {
    this.palette = p;
    const set = (m: LineMaterial | MeshBasicMaterial, c: string) => m.color.set(c);
    for (const l of [this.cut, this.block, this.steps, this.caliper, this.leader, this.bigonial]) set(l.material, p.coral);
    this.bigonialLabel.set(this.bigonialLabel.value, p.coral);
    set(this.midline.material, p.green);
    set(this.ticks.material, p.muted);
    set(this.zeroRef.material, p.muted);
    for (const h of Object.values(this.handles)) {
      set(h.ring.material, p.coral);
      set(h.fill.material, p.coral);
      h.label.set(h.label.value, p.coral);
    }
    for (const l of this.rulerLabels) l.set(l.value, p.muted);
    this.lastKey = '';
  }

  update(f: OverlayFrame) {
    const a = this.a;
    const camPos = f.camera.position;
    // The cut is drawn where it lies before the chin block moves: keep every key but the block's own.
    const zeroChin = Array.from(f.bone);
    for (const k of CHIN_KEYS) { const i = a.bone.names[k]; if (i !== undefined) zeroChin[i] = 0; }

    // Curves only need recomputing when the morphs change.
    const key = `${Array.from(f.bone).map((v) => v.toFixed(5))}|${Array.from(f.skin).map((v) => v.toFixed(5))}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      evalCurve(a.bone, a.osteotomy, zeroChin, LIFT, this.buf);
      writeLine(this.cut, this.buf, true);
      // The block edge is the cut moved by the chin block's full displacement.
      const moved = this.buf.slice();
      const d = f.block;
      for (let i = 0; i < moved.length; i += 3) { moved[i] += d.x; moved[i + 1] += d.y; moved[i + 2] += d.z; }
      writeLine(this.block, moved, true);
      const st = new Float32Array(this.stepIdx.length * 6);
      this.stepIdx.forEach((p, i) => {
        st.set(this.buf.subarray(p * 3, p * 3 + 3), i * 6);
        st.set(moved.subarray(p * 3, p * 3 + 3), i * 6 + 3);
      });
      writeLine(this.steps, st, false);
      if (a.midline.length > 1) {
        evalCurve(a.skin, a.midline, f.skin, 0.0005, this.midBuf);
        writeLine(this.midline, this.midBuf, true);
      }
    }

    // Caliper from the neutral pogonion to the current one, at pogonion height.
    const pog = a.bone.vertex(a.pogonion, f.bone, new Vector3());
    const y = this.neutralPog.y, z0 = this.neutralPog.z, z1 = pog.z;
    const t = 0.0022;
    this.caliper.visible = Math.abs(f.projection) > 0.05;
    writeLine(this.caliper, new Float32Array([
      0, y, z0, 0, y, z1,
      0, y - t, z0, 0, y + t, z0,
      0, y - t, z1, 0, y + t, z1,
      0, this.rulerY - 0.0012, z1, 0, this.rulerY + 0.0042, z1,
    ]), false);
    const mm = f.projection;
    this.readout.set(`${mm > 0.049 ? '+' : mm < -0.049 ? '−' : ''}${Math.abs(mm).toFixed(1)} mm`, this.palette.coral);
    this.readout.sprite.position.set(0, this.rulerY + 0.0046, z1);

    const move = Math.min(1, (f.block.length() * 1000) / 0.8);
    this.block.material.opacity = 0.85 * move * f.reveal;
    this.steps.material.opacity = 0.7 * move * f.reveal;

    // Handles.
    const grow = (h: HandleRing, at: Vector3, normal: Vector3 | null, visible: boolean) => {
      h.at.copy(at);
      const e = f.emphasis[h.id];
      const facing = normal ? normal.dot(camPos.clone().sub(at)) > 0 : true;
      const show = visible && f.handlesVisible;
      h.group.visible = show;
      h.label.sprite.visible = show && e > 0.02;
      if (!show) return;
      const px = h.radiusPx * (1 + 0.28 * e);
      const worldPerPx = (2 * at.distanceTo(camPos) * Math.tan((f.camera.fov * Math.PI) / 360)) / f.viewportH;
      h.group.position.copy(at);
      h.group.quaternion.copy(f.camera.quaternion);
      h.group.scale.setScalar(px * worldPerPx);
      const base = (facing ? 1 : 0.35) * f.reveal;
      h.ring.material.opacity = base;
      h.ring.material.linewidth = 1.5 + 0.75 * e;
      const filled = h.id === 'cleft' ? 0.85 * f.cleft : 0;
      h.fill.material.opacity = Math.max(filled, f.pressed === h.id ? 0.28 : f.selected.includes(h.id) ? 0.22 : 0.12 * e) * base;
      h.label.sprite.material.opacity = e * base;
      h.label.sprite.position.copy(at).addScaledVector(rightOf(f.camera), (px + 6) * worldPerPx);
      h.label.fit(f.camera.fov, f.viewportH);
    };
    const n = new Vector3();
    grow(this.handles.pogonion, pog.clone().addScaledVector(normalOf(a, a.pogonion, n), LIFT), n.clone(), true);
    for (const [id, vi] of [['gonionR', a.gonion[0]], ['gonionL', a.gonion[1]]] as const) {
      const p = a.bone.vertex(vi, f.bone, new Vector3());
      normalOf(a, vi, n);
      grow(this.handles[id], p.addScaledVector(n, 0.002), n.clone(), true);
    }
    // Bigonial width: a thin span between the two jaw angles with end ticks, shown while either
    // gonion is in hand or moved.
    const gR = this.handles.gonionR.at, gL = this.handles.gonionL.at;
    const width = (a.bone.vertex(a.gonion[1], f.bone, new Vector3()).x - a.bone.vertex(a.gonion[0], f.bone, new Vector3()).x) * 1000;
    const show = Math.max(f.emphasis.gonionR, f.emphasis.gonionL, Math.min(1, Math.abs(width - this.bigonial0) / 0.5));
    const tk = 0.003;
    writeLine(this.bigonial, new Float32Array([
      gR.x, gR.y, gR.z, gL.x, gL.y, gL.z,
      gR.x, gR.y - tk, gR.z, gR.x, gR.y + tk, gR.z,
      gL.x, gL.y - tk, gL.z, gL.x, gL.y + tk, gL.z,
    ]), false);
    this.bigonial.visible = f.handlesVisible && show > 0.01;
    this.bigonial.material.opacity = 0.75 * show * f.reveal;
    this.bigonialLabel.set(`${width.toFixed(1)} mm`, this.palette.coral);
    this.bigonialLabel.sprite.position.copy(gR).lerp(gL, 0.5);
    this.bigonialLabel.sprite.visible = this.bigonial.visible;
    this.bigonialLabel.sprite.material.opacity = show * f.reveal;
    this.bigonialLabel.fit(f.camera.fov, f.viewportH);

    const groove = a.bone.vertex(a.cleftPoint, f.bone, new Vector3());
    const callout = groove.clone().add(new Vector3(0, -0.012, 0.016));
    grow(this.handles.cleft, callout, null, true);
    writeLine(this.leader, new Float32Array([groove.x, groove.y, groove.z + LIFT, callout.x, callout.y, callout.z]), true);
    this.leader.visible = f.handlesVisible;
    this.leader.material.opacity = 0.75 * f.reveal;

    // Fades and constant-size labels.
    for (const m of [this.cut.material, this.ticks.material, this.zeroRef.material, this.caliper.material]) m.opacity = f.reveal;
    this.midline.material.opacity = 0.55 * f.reveal;
    this.midline.visible = f.showMidline;
    for (const l of [...this.rulerLabels, this.readout]) {
      l.fit(f.camera.fov, f.viewportH);
      l.sprite.material.opacity = f.reveal;
    }
    this.readout.sprite.material.opacity = f.reveal * (this.caliper.visible ? 1 : 0.7);
  }

  dispose() {
    this.group.traverse((o) => {
      const g = (o as Mesh).geometry;
      if (g) g.dispose();
    });
    for (const m of this.mats) m.dispose();
    for (const h of Object.values(this.handles)) { h.fill.material.dispose(); h.label.dispose(); }
    for (const l of [...this.rulerLabels, this.readout, this.bigonialLabel]) l.dispose();
  }
}

function normalOf(a: Anatomy, i: number, out: Vector3) {
  return out.fromArray(a.bone.normals, i * 3).normalize();
}

function rightOf(camera: PerspectiveCamera) {
  return new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
}
