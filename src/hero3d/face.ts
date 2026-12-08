// The visitor's face-mapped mesh (from src/scan) in place of the generic skin.
//
// Fit: the scan's size comes from an assumed 63 mm interpupillary distance,
// so it is only good to about 15 %. Rather than resize the skull, the face is
// fitted to it: nose tip on the generic nose tip, width scaled so landmarks
// 234 and 454 match the generic head's width at that level, height scaled so
// lower lip to menton matches. The planning overlay and its millimetres stay
// in the skull's frame.
//
// Edits: each face vertex borrows the morph deltas of the nearest generic skin
// vertex, so the same Advance, Retract, Cleft and JawWidth keys (and their
// smooth falloff from Blender) move the visitor's chin with the bone.

import {
  BufferAttribute, BufferGeometry, type Color, Float32BufferAttribute, Mesh, SRGBColorSpace, Texture, Vector3,
} from 'three';
import type { Anatomy } from './anatomy';
import type { FaceMesh } from './index';
import type { HeadParts } from './loader';
import { shellMaterial, type ShellUniforms } from './materials';
import { evalCurve } from './surface';

const NOSE_TIP = 1, LOWER_LIP = 17, MENTON = 152, FACE_R = 234, FACE_L = 454;
const FIT_LIMIT = 0.25; // never stretch more than 25 % in any axis

export class FaceLayer {
  readonly object: Mesh;
  private texture: Texture;
  private material: ReturnType<typeof shellMaterial>;

  constructor(private source: FaceMesh, parts: HeadParts, a: Anatomy, generic: ShellUniforms) {
    const n = source.positions.length / 3;
    // Scan frame (front -Y, up +Z) to three (front +Z, up +Y): (x, y, z) -> (x, z, -y).
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = source.positions[i * 3];
      pos[i * 3 + 1] = source.positions[i * 3 + 2];
      pos[i * 3 + 2] = -source.positions[i * 3 + 1];
    }
    const P = (i: number) => new Vector3().fromArray(pos, i * 3);

    // Generic references, measured on the Blender skin.
    const g = genericReferences(a);
    const scan = {
      nose: P(NOSE_TIP),
      width: P(FACE_R).distanceTo(P(FACE_L)),
      chin: P(LOWER_LIP).distanceTo(P(MENTON)),
      level: (P(FACE_R).y + P(FACE_L).y) / 2,
    };
    const fit = (r: number) => Math.min(1 + FIT_LIMIT, Math.max(1 - FIT_LIMIT, r));
    const sx = fit(widthAt(a, scan.level - scan.nose.y + g.nose.y) / scan.width);
    const sy = fit(g.chin / scan.chin);
    const sz = sx;
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (pos[i * 3] - scan.nose.x) * sx + g.nose.x;
      pos[i * 3 + 1] = (pos[i * 3 + 1] - scan.nose.y) * sy + g.nose.y;
      pos[i * 3 + 2] = (pos[i * 3 + 2] - scan.nose.z) * sz + g.nose.z;
    }

    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(source.uvs), 2));
    geo.setIndex(new BufferAttribute(new Uint16Array(source.indices), 1));
    geo.computeVertexNormals();
    geo.setAttribute('edge', new Float32BufferAttribute(edgeDistance(n, source.indices), 1));

    // Borrow morph deltas from the nearest generic skin vertex on the face side.
    const skin = a.skin;
    const deltas = skin.deltas.map(() => new Float32Array(n * 3));
    const p = new Vector3();
    for (let i = 0; i < n; i++) {
      p.fromArray(pos, i * 3);
      const j = skin.nearest(p, (k) => skin.normals[k * 3 + 2] > -0.2 && skin.base[k * 3 + 2] > 0);
      if (j < 0) continue;
      for (let k = 0; k < deltas.length; k++) deltas[k].set(skin.deltas[k].subarray(j * 3, j * 3 + 3), i * 3);
    }
    geo.morphAttributes.position = deltas.map((d) => new BufferAttribute(d, 3));
    geo.morphTargetsRelative = true;

    this.texture = new Texture(source.texture);
    this.texture.flipY = false;
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.needsUpdate = true;
    this.material = shellMaterial({ map: this.texture, edgeFade: true });
    const u = this.material.userData.uniforms;
    u.uFadeLow.value = generic.uFadeLow.value;
    u.uFadeHigh.value = generic.uFadeHigh.value;
    u.uLineStep.value = generic.uLineStep.value;

    this.object = new Mesh(geo, this.material);
    this.object.name = 'Face';
    this.object.renderOrder = parts.skin.renderOrder;
    this.object.morphTargetInfluences = deltas.map(() => 0);
    this.object.morphTargetDictionary = { ...skin.names };
  }

  /** Same influences as the bone, in the same morph order. */
  apply(influences: ArrayLike<number>) {
    const out = this.object.morphTargetInfluences!;
    for (let i = 0; i < out.length; i++) out[i] = influences[i];
  }

  setOpacity(o: number) {
    // The photo needs more presence than the plain shell to read as a face.
    this.material.userData.uniforms.uOpacity.value = Math.min(1, o * 1.35);
    this.object.visible = o > 0.004;
  }

  setRim(rim: Color, line: Color) {
    const u = this.material.userData.uniforms;
    u.uRim.value.copy(rim);
    u.uLine.value.copy(line);
  }

  dispose() {
    this.object.removeFromParent();
    this.object.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
    // The scan hands over ownership of its frame.
    this.source.texture.close?.();
  }
}

/** Nose tip and lower-lip-to-menton height on the generic skin profile. */
function genericReferences(a: Anatomy) {
  const xyz = evalCurve(a.skin, a.midline, [], 0, new Float32Array(a.midline.length * 3));
  let nose = -1, lip = -1, menton = -1;
  for (let i = 0; i < a.midline.length; i++) {
    const y = xyz[i * 3 + 1], z = xyz[i * 3 + 2];
    if (nose < 0 || z > xyz[nose * 3 + 2]) nose = i;
    if (y < -0.058 && y > -0.074 && (lip < 0 || z > xyz[lip * 3 + 2])) lip = i;
    if (z > 0.06 && (menton < 0 || y < xyz[menton * 3 + 1])) menton = i;
  }
  const at = (i: number) => new Vector3().fromArray(xyz, i * 3);
  return { nose: at(nose), chin: at(lip).distanceTo(at(menton)) };
}

/** Full width of the generic skin at height y, in front of the ears. */
function widthAt(a: Anatomy, y: number) {
  let w = 0;
  const b = a.skin.base;
  for (let i = 0; i < a.skin.count; i++) {
    if (Math.abs(b[i * 3 + 1] - y) < 0.004 && b[i * 3 + 2] > 0.0 && b[i * 3 + 2] < 0.07) w = Math.max(w, Math.abs(b[i * 3]));
  }
  return w * 2 || 0.13;
}

/** 0 on the open rim of the mesh, rising to 1 three rings inwards. */
function edgeDistance(n: number, idx: ArrayLike<number>) {
  const count = new Map<number, number>();
  const key = (a: number, b: number) => (a < b ? a * 65536 + b : b * 65536 + a);
  const nb: number[][] = Array.from({ length: n }, () => []);
  for (let t = 0; t < idx.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = idx[t + e], b = idx[t + ((e + 1) % 3)];
      const k = key(a, b);
      count.set(k, (count.get(k) ?? 0) + 1);
      nb[a].push(b);
      nb[b].push(a);
    }
  }
  const ring = new Array<number>(n).fill(Infinity);
  let frontier: number[] = [];
  for (const [k, c] of count) {
    if (c !== 1) continue;
    for (const v of [Math.floor(k / 65536), k % 65536]) if (ring[v]) { ring[v] = 0; frontier.push(v); }
  }
  for (let r = 1; r <= 3 && frontier.length; r++) {
    const next: number[] = [];
    for (const v of frontier) for (const u of nb[v]) if (ring[u] > r) { ring[u] = r; next.push(u); }
    frontier = next;
  }
  return Float32Array.from(ring, (r) => Math.min(1, r / 3));
}
