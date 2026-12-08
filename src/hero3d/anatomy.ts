// Landmarks and planning curves read off the Blender meshes once, at load.
// Coordinates are glTF/three: metres, face towards +Z, up +Y, +X = the
// subject's left.

import { Vector3 } from 'three';
import type { HeadParts } from './loader';
import { MorphedMesh, evalCurve, isoContour, type EdgePoint } from './surface';

/** Chin-block travel at influence 1, from the Blender keys (tools/blender/keys.py). */
export const ADVANCE_MM = 10;
export const RETRACT_MM = 6;
export const JAW_MM = 7;
/** Persona baseline: the pogonion sits 38 mm below the lower lip. Copy elsewhere depends on it. */
export const POGONION_BASE_MM = 38;
/** Labiomental angle shown at neutral; the change is measured on the morphed skin. */
export const LABIOMENTAL_BASE_DEG = 132;

export interface Anatomy {
  bone: MorphedMesh;
  skin: MorphedMesh;
  pogonion: number;            // mandible vertex
  gonion: [number, number];    // mandible vertices, right (-X) then left (+X)
  cleftPoint: number;          // mandible vertex at the bottom of the midline groove
  osteotomy: EdgePoint[];      // on the mandible
  midline: EdgePoint[];        // on the skin, x = 0, face side only
  profile: EdgePoint[];        // on the skin, just off the midline, for measuring
  advanceDir: Vector3;         // chin-block displacement per mm of advance
}

export function readAnatomy(parts: HeadParts): Anatomy {
  const bone = new MorphedMesh(parts.mandible);
  const skin = new MorphedMesh(parts.skin);
  const bx = (i: number) => bone.base[i * 3];

  const pogonion = bone.nearest(new Vector3(0, -0.0899, 0.102), (i) => Math.abs(bx(i)) < 0.004);
  const gonion: [number, number] = [
    bone.nearest(new Vector3(-0.0465, -0.0705, 0.034)),
    bone.nearest(new Vector3(0.0465, -0.0705, 0.034)),
  ];
  const cleftPoint = bone.nearest(new Vector3(0, -0.097, 0.104), (i) => Math.abs(bx(i)) < 0.003);

  // The chin block's weight per vertex is its Advance travel over 10 mm. The
  // osteotomy is the 0.5 iso-line of that weight on the outer cortex.
  const adv = bone.delta('Advance')!;
  const weight = new Float32Array(bone.count);
  for (let i = 0; i < bone.count; i++) weight[i] = adv[i * 3 + 2] / (ADVANCE_MM / 1000);
  const outer = (m: MorphedMesh) => (a: number, b: number, c: number) => {
    // Normal points away from the arch's centre line (x = 0, z = 0.06).
    let s = 0;
    for (const i of [a, b, c]) {
      s += m.normals[i * 3] * m.base[i * 3] + m.normals[i * 3 + 2] * (m.base[i * 3 + 2] - 0.06);
    }
    return s > 0;
  };
  const osteotomy = isoContour(bone, weight, 0.5, outer(bone))[0] ?? [];

  const xField = new Float32Array(skin.count);
  for (let i = 0; i < skin.count; i++) xField[i] = skin.base[i * 3];
  const front = (lo: number) => (a: number, b: number, c: number) =>
    skin.normals[a * 3 + 2] + skin.normals[b * 3 + 2] + skin.normals[c * 3 + 2] > lo;
  const midline = bestRun(skin, isoContour(skin, xField, 0, front(-0.6)), (p) => p.z > 0.035 && p.y > -0.15);
  // Just off the midline so a chin cleft does not dent the measured profile.
  const profile = bestRun(skin, isoContour(skin, xField, 0.008, front(0)), (p) => p.z > 0.06 && p.y < -0.05 && p.y > -0.115);

  const advanceDir = new Vector3(adv[pogonion * 3], adv[pogonion * 3 + 1], adv[pogonion * 3 + 2]);
  advanceDir.divideScalar(Math.max(1e-6, weight[pogonion] * ADVANCE_MM));

  return { bone, skin, pogonion, gonion, cleftPoint, osteotomy, midline, profile, advanceDir };
}

/** Longest kept run over all chains: the nose or lips can split an iso-line into pieces. */
function bestRun(m: MorphedMesh, chains: EdgePoint[][], keep: (p: Vector3) => boolean): EdgePoint[] {
  let best: EdgePoint[] = [];
  for (const c of chains) {
    if (c.length <= best.length) continue;
    const run = trimTo(m, c, keep);
    if (run.length > best.length) best = run;
  }
  return best;
}

/** Longest run of a chain whose base-pose points pass `keep`. */
function trimTo(m: MorphedMesh, chain: EdgePoint[], keep: (p: Vector3) => boolean): EdgePoint[] {
  const xyz = evalCurve(m, chain, [], 0, new Float32Array(chain.length * 3));
  const p = new Vector3();
  let best: EdgePoint[] = [], run: EdgePoint[] = [];
  for (let i = 0; i < chain.length; i++) {
    if (keep(p.fromArray(xyz, i * 3))) run.push(chain[i]);
    else { if (run.length > best.length) best = run; run = []; }
  }
  return run.length > best.length ? run : best;
}

const scratch = new Float32Array(3 * 2048);

/**
 * Labiomental angle on the morphed soft-tissue profile: the angle at the
 * deepest point of the fold (soft-tissue B point) between the lower lip
 * (labrale inferius) and the soft-tissue pogonion. Returned as a change from
 * neutral added to the clinical baseline, since the generic head is a sketch.
 */
export function labiomentalRaw(a: Anatomy, skinInfl: ArrayLike<number>): number {
  const n = Math.min(a.profile.length, 2048);
  const xyz = evalCurve(a.skin, a.profile.slice(0, n), skinInfl, 0, scratch);
  let li = -1, pog = -1;
  for (let i = 0; i < n; i++) {
    const y = xyz[i * 3 + 1], z = xyz[i * 3 + 2];
    if (y > -0.074 && (li < 0 || z > xyz[li * 3 + 2])) li = i;
    if (y < -0.084 && (pog < 0 || z > xyz[pog * 3 + 2])) pog = i;
  }
  if (li < 0 || pog < 0) return 0;
  const yLi = xyz[li * 3 + 1], yPog = xyz[pog * 3 + 1];
  let b = -1;
  for (let i = 0; i < n; i++) {
    const y = xyz[i * 3 + 1];
    if (y < yLi && y > yPog && (b < 0 || xyz[i * 3 + 2] < xyz[b * 3 + 2])) b = i;
  }
  if (b < 0) return 0;
  const by = xyz[b * 3 + 1], bz = xyz[b * 3 + 2];
  const ang = Math.atan2(yLi - by, xyz[li * 3 + 2] - bz) - Math.atan2(yPog - by, xyz[pog * 3 + 2] - bz);
  return (ang * 180) / Math.PI;
}
