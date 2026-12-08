// Parametric lower-face geometry. Every silhouette on the site (hero poster,
// procedure diagrams, simulated case files, the self-assessment glyphs and the
// 404) comes from these two functions, so they share one drawing language.
//
// Lateral view faces right. viewBox is 0 0 240 300, roughly 2 units per mm.

export type Pt = { x: number; y: number };

export interface LateralParams {
  /** chin projection in mm (+ forward, - back) */
  proj?: number;
  /** vertical chin change in mm (+ longer) */
  drop?: number;
  /** lower lip prominence in mm */
  lip?: number;
  /** extra depth of the labiomental fold in mm */
  fold?: number;
  /** neck set-back in mm */
  neck?: number;
  /** nose tip projection in mm */
  nose?: number;
}

export interface Lateral {
  /** open contour, for strokes */
  line: string;
  /** contour closed to the back of the head, for fills */
  fill: string;
  pogonion: Pt;
  fold: Pt;
  menton: Pt;
}

export const UNIT = 2; // viewBox units per mm
/** x of the lower lip's most forward point: the reference line for projection */
export const LIP_X = 190;
const f = (n: number) => Math.round(n * 10) / 10;

/** Catmull-Rom through points, emitted as cubic Béziers. */
function smooth(pts: Pt[], tension = 0.5): string {
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const t = tension / 3;
    const c1 = { x: p1.x + (p2.x - p0.x) * t, y: p1.y + (p2.y - p0.y) * t };
    const c2 = { x: p2.x - (p3.x - p1.x) * t, y: p2.y - (p3.y - p1.y) * t };
    d += ` C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(p2.x)} ${f(p2.y)}`;
  }
  return d;
}

export function lateral(p: LateralParams = {}): Lateral {
  const proj = (p.proj ?? 0) * UNIT;
  const drop = (p.drop ?? 0) * UNIT;
  const lip = (p.lip ?? 0) * UNIT;
  const fold = (p.fold ?? 0) * UNIT;
  const neck = (p.neck ?? 0) * UNIT;
  const nose = (p.nose ?? 0) * UNIT;

  const pogonion = { x: 190 + proj, y: 202 + drop };
  const foldPt = { x: 174 - fold + proj * 0.3, y: 171 + drop * 0.25 };
  const menton = { x: 170 + proj * 0.8, y: 228 + drop };

  const pts: Pt[] = [
    { x: 150, y: -140 },
    { x: 158, y: -60 },
    { x: 168, y: 0 },
    { x: 190 + nose * 0.5, y: 40 },
    { x: 210 + nose, y: 72 },
    { x: 203 + nose * 0.8, y: 85 },
    { x: 181, y: 94 },
    { x: 185, y: 106 },
    { x: 190 + lip * 0.3, y: 120 },
    { x: 183, y: 132 },
    { x: 189 + lip, y: 143 },
    { x: 185 + lip * 0.6, y: 156 },
    foldPt,
    { x: 183 + proj * 0.85, y: 187 + drop * 0.6 },
    pogonion,
    { x: 186 + proj * 0.95, y: 216 + drop * 0.9 },
    menton,
    { x: 132 + proj * 0.25 - neck, y: 242 + drop * 0.5 },
    { x: 114 - neck, y: 262 },
    { x: 106 - neck, y: 304 },
  ];
  const line = smooth(pts);
  return { line, fill: `${line} L0 304 L0 -140 Z`, pogonion, fold: foldPt, menton };
}

/** A horizontal fade for silhouette fills, so the head dissolves toward the back. */
export function fadeDef(id: string) {
  return `<defs><linearGradient id="${id}" x1="0" x2="1" y1="0" y2="0"><stop class="fade-stop" offset="0.05" stop-opacity="0"/><stop class="fade-stop" offset="0.7" stop-opacity="1"/></linearGradient></defs>`;
}

export interface FrontalParams {
  /** extra jaw width per side in mm */
  width?: number;
  /** sideways shift of the chin in mm (+ to the viewer's right) */
  shift?: number;
}

/** Frontal lower face: jaw outline and lips. viewBox 0 0 240 300. */
export function frontal(p: FrontalParams = {}) {
  const w = (p.width ?? 0) * UNIT;
  const sh = (p.shift ?? 0) * UNIT;
  const jaw = smooth([
    { x: 30 - w, y: -4 },
    { x: 34 - w, y: 90 },
    { x: 52 - w * 0.6 + sh * 0.3, y: 178 },
    { x: 86 + sh * 0.8, y: 238 },
    { x: 120 + sh, y: 252 },
    { x: 154 + sh * 0.8, y: 238 },
    { x: 188 + w * 0.6 + sh * 0.3, y: 178 },
    { x: 206 + w, y: 90 },
    { x: 210 + w, y: -4 },
  ]);
  const lip = smooth([
    { x: 84, y: 150 },
    { x: 102, y: 162 },
    { x: 120, y: 165 },
    { x: 138, y: 162 },
    { x: 156, y: 150 },
  ]);
  const mouth = smooth([
    { x: 82, y: 140 },
    { x: 101, y: 143 },
    { x: 120, y: 141 },
    { x: 139, y: 143 },
    { x: 158, y: 140 },
  ]);
  // The cleft sits on the midline, from the menton up toward the lip.
  return { jaw, lip, mouth, cleft: `M${120 + sh} 251 C${119.2 + sh} 236 ${119.2 + sh * 0.6} 222 ${120 + sh * 0.4} 209`, chin: { x: 120 + sh, y: 252 } };
}

/**
 * Labiomental angle as the 3D studio measures it on the model's soft tissue, every 2 mm from -12
 * to +16, so the planning drawing reads the same before the 3D loads or without it.
 */
const LABIOMENTAL = [156.9, 153.2, 148.8, 145.2, 141, 136.3, 132, 131.8, 130.4, 128, 123.5, 121.7, 120.1, 118.6, 117.3];

export function measureFromProjection(mm: number) {
  const t = Math.min(LABIOMENTAL.length - 1, Math.max(0, (mm + 12) / 2));
  const i = Math.min(LABIOMENTAL.length - 2, Math.floor(t));
  const deg = LABIOMENTAL[i] + (LABIOMENTAL[i + 1] - LABIOMENTAL[i]) * (t - i);
  return { pogonionMm: 38 + mm, labiomentalDeg: Math.round(deg * 10) / 10 };
}
