// Landmarks -> FaceMesh geometry. Pure functions, no DOM, so it can be tested
// on its own.
//
// COORDINATE CONVERSION (documented contract for src/hero3d)
//
// MediaPipe gives, per landmark, x and y normalised to the image width and
// height (origin top-left, y down) and z as relative depth in roughly the same
// units as x (image widths), negative towards the camera, origin near the
// centre of the head. The camera frame is used UNMIRRORED (the true view, as a
// second person would see the face); only the on-screen preview is mirrored.
//
// 1. To pixels:   px = x * W,  py = y * H,  pz = z * W
// 2. To the output frame (right-handed, front = -Y, up = +Z):
//        X =  px        (image right = the subject's LEFT side)
//        Y =  pz        (away from the camera = towards the back of the head)
//        Z = -py        (up)
//    This matches Blender's "-Y forward, Z up": a head facing -Y has its left
//    side on +X.
// 3. Scale to metres: s = 0.063 / |iris_R - iris_L| (pixels), assuming an
//    interpupillary distance of 63 mm (adult average; real IPDs run about
//    54 to 74 mm, so absolute size is only good to roughly +-15 %). Without
//    iris landmarks the eye-corner midpoints stand in.
// 4. Frontalise: a rotation (Horn's quaternion method, rotation only) is
//    fitted from the measured points to MediaPipe's canonical face, and its
//    inverse is applied, so a slightly turned or tilted head comes out
//    facing -Y with the eyes level.
// 5. Depth clean-up: MediaPipe's z is relative and noisy, so it is smoothed
//    over the mesh (two Laplacian passes on Y only, face-oval vertices held)
//    and then blended 35 %
//    towards the canonical face's depth at the same landmark. Without the
//    prior a single frame often gives a flat or bulging "mask" profile.
// 6. Origin: the midpoint of landmarks 234 and 454, the face-contour points
//    just in front of the ears. The anatomical head centre is roughly 5 to
//    6 cm further back (+Y) from there.
//
// UVs map the CAPTURED FRAME, not a generic texture: u, v are the landmark's
// pixel position inside the square crop that becomes `texture`, with the
// origin at the TOP-LEFT (glTF convention). Use texture.flipY = false in
// Three.js (which is also what ImageBitmap uploads need).

import { CANONICAL_POS, CANONICAL_TRIS } from './canonical';
import { CHIN_IDX, JAW_IDX, LM } from './indices';

export const N = 468;
export const IPD_M = 0.063;
/** Weight of the canonical-depth prior, 0 = raw MediaPipe z, 1 = canonical. */
export const DEPTH_PRIOR = 0.35;

export type Landmark = { x: number; y: number; z: number };
export type Crop = { sx: number; sy: number; size: number };

export interface MeshGeometry {
  positions: Float32Array; uvs: Float32Array; indices: Uint16Array;
  chinIdx: number[]; jawIdx: number[]; jawWidthM: number; chinHeightM: number;
  /** Approximate head yaw/pitch/roll (degrees) that frontalisation removed. Diagnostic only. */
  pose: { yaw: number; pitch: number; roll: number };
}

type V3 = [number, number, number];

/** Canonical face in the output frame, metres, eye-centre distance = IPD_M. */
const CANON: Float32Array = (() => {
  const out = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    out[i * 3] = CANONICAL_POS[i * 3];          // x right
    out[i * 3 + 1] = -CANONICAL_POS[i * 3 + 2]; // front (+z) -> -Y
    out[i * 3 + 2] = CANONICAL_POS[i * 3 + 1];  // up
  }
  const ipd = eyeDist(out, false);
  const k = IPD_M / ipd;
  for (let i = 0; i < out.length; i++) out[i] *= k;
  return out;
})();

/** Vertex adjacency from the canonical triangulation (shared with output). */
const NEIGHBOURS: number[][] = (() => {
  const sets = Array.from({ length: N }, () => new Set<number>());
  for (let t = 0; t < CANONICAL_TRIS.length; t += 3) {
    const a = CANONICAL_TRIS[t], b = CANONICAL_TRIS[t + 1], c = CANONICAL_TRIS[t + 2];
    sets[a].add(b); sets[a].add(c); sets[b].add(a); sets[b].add(c); sets[c].add(a); sets[c].add(b);
  }
  return sets.map((s) => [...s]);
})();

/** Vertices on the open edge of the mesh (the face oval). Laplacian smoothing
 *  would pull them towards the interior and flatten the sides, so they keep
 *  their own depth. */
const BOUNDARY: Uint8Array = (() => {
  const count = new Map<number, number>();
  for (let t = 0; t < CANONICAL_TRIS.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = CANONICAL_TRIS[t + k], b = CANONICAL_TRIS[t + (k + 1) % 3];
    const key = a < b ? a * 1000 + b : b * 1000 + a;
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  const out = new Uint8Array(N);
  for (const [key, c] of count) if (c === 1) { out[Math.floor(key / 1000)] = 1; out[key % 1000] = 1; }
  return out;
})();

function get(p: ArrayLike<number>, i: number): V3 { return [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]; }
function dist(a: V3, b: V3) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
function mid(a: V3, b: V3): V3 { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]; }

function eyeDist(p: ArrayLike<number>, hasIris: boolean): number {
  if (hasIris) return dist(get(p, LM.rightIris), get(p, LM.leftIris));
  const r = mid(get(p, LM.rightEyeOuter), get(p, LM.rightEyeInner));
  const l = mid(get(p, LM.leftEyeOuter), get(p, LM.leftEyeInner));
  return dist(r, l);
}

/** Symmetric 4x4 eigen decomposition by cyclic Jacobi; returns the eigenvector
 *  of the largest eigenvalue. Used for Horn's absolute-orientation quaternion. */
function maxEigenvector4(m: number[][]): number[] {
  const a = m.map((r) => r.slice());
  const v = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) off += a[p][q] * a[p][q];
    if (off < 1e-22) break;
    for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) {
      if (Math.abs(a[p][q]) < 1e-30) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 4; k++) {
        const akp = a[k][p], akq = a[k][q];
        a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq;
      }
      for (let k = 0; k < 4; k++) {
        const apk = a[p][k], aqk = a[q][k];
        a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk;
      }
      for (let k = 0; k < 4; k++) {
        const vkp = v[k][p], vkq = v[k][q];
        v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq;
      }
    }
  }
  let best = 0;
  for (let i = 1; i < 4; i++) if (a[i][i] > a[best][best]) best = i;
  return [v[0][best], v[1][best], v[2][best], v[3][best]];
}

/** Rotation matrix (row-major 3x3) that best maps centred `src` onto centred `dst`. */
function fitRotation(src: Float32Array, dst: Float32Array): number[] {
  let sxx = 0, sxy = 0, sxz = 0, syx = 0, syy = 0, syz = 0, szx = 0, szy = 0, szz = 0;
  for (let i = 0; i < N; i++) {
    const [ax, ay, az] = get(src, i), [bx, by, bz] = get(dst, i);
    sxx += ax * bx; sxy += ax * by; sxz += ax * bz;
    syx += ay * bx; syy += ay * by; syz += ay * bz;
    szx += az * bx; szy += az * by; szz += az * bz;
  }
  const q = maxEigenvector4([
    [sxx + syy + szz, syz - szy, szx - sxz, sxy - syx],
    [syz - szy, sxx - syy - szz, sxy + syx, szx + sxz],
    [szx - sxz, sxy + syx, -sxx + syy - szz, syz + szy],
    [sxy - syx, szx + sxz, syz + szy, -sxx - syy + szz],
  ]);
  const [w, x, y, z] = q;
  return [
    w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z,
  ];
}

function centre(p: Float32Array): V3 {
  const c: V3 = [0, 0, 0];
  for (let i = 0; i < N; i++) { c[0] += p[i * 3]; c[1] += p[i * 3 + 1]; c[2] += p[i * 3 + 2]; }
  return [c[0] / N, c[1] / N, c[2] / N];
}

/**
 * Build mesh geometry from one set of landmarks.
 * @param lm  MediaPipe landmarks (468 or 478) for ONE face.
 * @param W,H pixel size of the frame they were detected on.
 * @param crop the square region of that frame that becomes the texture.
 * @param depth optional per-landmark z to use instead of lm[i].z (e.g. a
 *              temporally smoothed z from the live preview).
 */
export function buildGeometry(lm: Landmark[], W: number, H: number, crop: Crop, depth?: Float32Array): MeshGeometry {
  if (lm.length < N) throw new Error(`expected ${N}+ landmarks, got ${lm.length}`);
  const hasIris = lm.length >= 478;
  const count = hasIris ? 478 : N;

  // 1-2. pixels, output axes
  const raw = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const z = depth && i < N ? depth[i] : lm[i].z;
    raw[i * 3] = lm[i].x * W;
    raw[i * 3 + 1] = z * W;
    raw[i * 3 + 2] = -lm[i].y * H;
  }
  // 3. metres from the assumed IPD
  const s = IPD_M / eyeDist(raw, hasIris);
  const m = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) m[i] = raw[i] * s;

  // 4. frontalise: rotate measured onto the canonical face
  const cm = centre(m), cc = centre(CANON);
  const mc = new Float32Array(N * 3), canc = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) {
    mc[i * 3 + k] = m[i * 3 + k] - cm[k];
    canc[i * 3 + k] = CANON[i * 3 + k] - cc[k];
  }
  const R = fitRotation(mc, canc);
  const p = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const [x, y, z] = get(mc, i);
    p[i * 3] = R[0] * x + R[1] * y + R[2] * z;
    p[i * 3 + 1] = R[3] * x + R[4] * y + R[5] * z;
    p[i * 3 + 2] = R[6] * x + R[7] * y + R[8] * z;
  }

  // 5. depth: Laplacian smoothing on Y, then the canonical prior
  let ys = new Float32Array(N);
  for (let i = 0; i < N; i++) ys[i] = p[i * 3 + 1];
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      if (BOUNDARY[i]) { next[i] = ys[i]; continue; }
      const nb = NEIGHBOURS[i];
      let sum = 0;
      for (const j of nb) sum += ys[j];
      next[i] = 0.5 * ys[i] + 0.5 * (sum / nb.length);
    }
    ys = next;
  }
  // both sets are centred on their centroids, so the blend does not shift the face
  for (let i = 0; i < N; i++) p[i * 3 + 1] = (1 - DEPTH_PRIOR) * ys[i] + DEPTH_PRIOR * canc[i * 3 + 1];

  // 6. origin between the ear-side contour points
  const o = mid(get(p, LM.faceRight), get(p, LM.faceLeft));
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) p[i * 3 + k] -= o[k];

  // UVs: landmark position inside the texture crop, top-left origin
  const uvs = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    uvs[i * 2] = (lm[i].x * W - crop.sx) / crop.size;
    uvs[i * 2 + 1] = (lm[i].y * H - crop.sy) / crop.size;
  }

  // Head pose that was removed. R maps measured -> frontal, so the head's own
  // rotation is its inverse. Small-angle readout: yaw about Z (up), pitch
  // about X, roll about Y (the viewing axis).
  const deg = 180 / Math.PI;
  const yaw = -Math.atan2(R[3], R[0]) * deg;
  const pitch = -Math.atan2(R[7], R[8]) * deg;
  const roll = -Math.atan2(R[2], R[8]) * deg;

  return {
    positions: p,
    uvs,
    indices: new Uint16Array(CANONICAL_TRIS),
    chinIdx: CHIN_IDX.slice(),
    jawIdx: JAW_IDX.slice(),
    jawWidthM: dist(get(p, LM.faceRight), get(p, LM.faceLeft)),
    chinHeightM: dist(get(p, LM.lowerLipCentre), get(p, LM.menton)),
    pose: { yaw, pitch, roll },
  };
}

/** Square crop around the landmarks, padded, kept inside the frame where possible. */
export function faceCrop(lm: Landmark[], W: number, H: number, pad = 0.18): Crop {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < N; i++) {
    const x = lm[i].x * W, y = lm[i].y * H;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  let size = Math.max(x1 - x0, y1 - y0) * (1 + pad * 2);
  size = Math.min(size, W, H);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const sx = Math.min(Math.max(cx - size / 2, 0), W - size);
  const sy = Math.min(Math.max(cy - size / 2, 0), H - size);
  return { sx: Math.round(sx), sy: Math.round(sy), size: Math.round(size) };
}

/** Exposed for tests and the debug page. */
export const _canonical = CANON;
