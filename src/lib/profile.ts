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

  const pogonion = { x: 186 + proj, y: 204 + drop };
  const foldPt = { x: 167 - fold + proj * 0.3, y: 166 + drop * 0.25 };
  const menton = { x: 164 + proj * 0.8, y: 236 + drop };

  const pts: Pt[] = [
    { x: 166, y: -4 },
    { x: 192 + nose * 0.6, y: 20 },
    { x: 212 + nose, y: 38 },
    { x: 196 + nose * 0.4, y: 56 },
    { x: 176, y: 64 },
    { x: 186, y: 96 },
    { x: 188 + lip * 0.3, y: 104 },
    { x: 177, y: 120 },
    { x: 186 + lip, y: 136 },
    { x: 181 + lip * 0.6, y: 150 },
    foldPt,
    { x: 180 + proj * 0.85, y: 184 + drop * 0.6 },
    pogonion,
    { x: 182 + proj * 0.95, y: 222 + drop * 0.9 },
    menton,
    { x: 128 + proj * 0.25 - neck, y: 250 + drop * 0.5 },
    { x: 110 - neck, y: 268 },
    { x: 100 - neck, y: 304 },
  ];
  const line = smooth(pts);
  return { line, fill: `${line} L0 304 L0 -4 Z`, pogonion, fold: foldPt, menton };
}

export interface FrontalParams {
  /** extra jaw width per side in mm */
  width?: number;
}

/** Frontal lower face: jaw outline and lower lip. viewBox 0 0 240 300. */
export function frontal(p: FrontalParams = {}) {
  const w = (p.width ?? 0) * UNIT;
  const jaw = smooth([
    { x: 30 - w, y: -4 },
    { x: 34 - w, y: 90 },
    { x: 52 - w * 0.6, y: 178 },
    { x: 86, y: 238 },
    { x: 120, y: 252 },
    { x: 154, y: 238 },
    { x: 188 + w * 0.6, y: 178 },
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
  return { jaw, lip, mouth, cleft: 'M120 251 C119.2 236 119.2 222 120 209', cleftBase: { x: 120, y: 251 } };
}

/** Same formula the hero stub uses, so the readout agrees before the 3D loads. */
export function measureFromProjection(mm: number) {
  return { pogonionMm: 38 + mm, labiomentalDeg: 132 - mm * 1.4 };
}
