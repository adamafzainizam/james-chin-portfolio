// Curves that live ON a morphing mesh. A curve point is stored as a position
// along a mesh edge (vertex a, vertex b, fraction t), so it can be evaluated
// for any set of morph influences on the CPU. That is how the osteotomy line,
// the midline and the measurement profile follow the bone and soft tissue
// exactly, without reading anything back from the GPU.

import { BufferGeometry, Mesh, Vector3 } from 'three';

export type EdgePoint = { a: number; b: number; t: number };

export class MorphedMesh {
  readonly count: number;
  readonly base: Float32Array;
  readonly normals: Float32Array;
  readonly index: ArrayLike<number>;
  /** One delta array per morph target, in the mesh's morph order. */
  readonly deltas: Float32Array[];
  readonly names: Record<string, number>;

  constructor(readonly mesh: Mesh) {
    const g = mesh.geometry as BufferGeometry;
    this.base = g.attributes.position.array as Float32Array;
    this.normals = g.attributes.normal.array as Float32Array;
    this.count = g.attributes.position.count;
    this.index = g.index!.array;
    this.deltas = (g.morphAttributes.position ?? []).map((a) => a.array as Float32Array);
    this.names = mesh.morphTargetDictionary ?? {};
  }

  delta(name: string): Float32Array | undefined {
    const i = this.names[name];
    return i === undefined ? undefined : this.deltas[i];
  }

  /** Morphed position of vertex i for the given influences (morph order). */
  vertex(i: number, infl: ArrayLike<number>, out: Vector3): Vector3 {
    const o = i * 3;
    let x = this.base[o], y = this.base[o + 1], z = this.base[o + 2];
    for (let k = 0; k < this.deltas.length; k++) {
      const w = infl[k];
      if (!w) continue;
      const d = this.deltas[k];
      x += w * d[o]; y += w * d[o + 1]; z += w * d[o + 2];
    }
    return out.set(x, y, z);
  }

  /** Index of the vertex nearest to p (base pose), optionally filtered. */
  nearest(p: Vector3, accept: (i: number) => boolean = () => true): number {
    let best = -1, bestD = Infinity;
    for (let i = 0; i < this.count; i++) {
      if (!accept(i)) continue;
      const dx = this.base[i * 3] - p.x, dy = this.base[i * 3 + 1] - p.y, dz = this.base[i * 3 + 2] - p.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }
}

const va = new Vector3(), vb = new Vector3(), na = new Vector3(), nb = new Vector3();

/**
 * Evaluate a curve into a flat xyz array, pushed `lift` metres off the surface
 * along the interpolated normal so the line never sinks into the mesh.
 */
export function evalCurve(m: MorphedMesh, pts: EdgePoint[], infl: ArrayLike<number>, lift: number, out: Float32Array) {
  for (let i = 0; i < pts.length; i++) {
    const { a, b, t } = pts[i];
    m.vertex(a, infl, va);
    m.vertex(b, infl, vb);
    va.lerp(vb, t);
    na.fromArray(m.normals, a * 3);
    nb.fromArray(m.normals, b * 3);
    na.lerp(nb, t).normalize();
    va.addScaledVector(na, lift);
    out[i * 3] = va.x; out[i * 3 + 1] = va.y; out[i * 3 + 2] = va.z;
  }
  return out;
}

/**
 * Iso-line of a per-vertex scalar field (marching triangles), chained into
 * polylines. `keep(a, b, c)` filters triangles (for example, outer surface
 * only). Returns every chain, longest first.
 */
export function isoContour(
  m: MorphedMesh, field: ArrayLike<number>, level: number,
  keep: (a: number, b: number, c: number) => boolean = () => true,
): EdgePoint[][] {
  const idx = m.index;
  const key = (a: number, b: number) => (a < b ? a * 1e7 + b : b * 1e7 + a);
  const points = new Map<number, EdgePoint>();
  const links = new Map<number, number[]>();
  const link = (p: number, q: number) => {
    (links.get(p) ?? links.set(p, []).get(p)!).push(q);
  };

  for (let t = 0; t < idx.length; t += 3) {
    const tri = [idx[t], idx[t + 1], idx[t + 2]];
    const hits: number[] = [];
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      const fa = field[a] - level, fb = field[b] - level;
      if ((fa < 0) === (fb < 0)) continue;
      const k = key(a, b);
      if (!points.has(k)) points.set(k, { a, b, t: fa / (fa - fb) });
      hits.push(k);
    }
    if (hits.length === 2 && keep(tri[0], tri[1], tri[2])) {
      link(hits[0], hits[1]);
      link(hits[1], hits[0]);
    }
  }

  const seen = new Set<number>();
  const chains: EdgePoint[][] = [];
  const walk = (start: number) => {
    const out: number[] = [start];
    seen.add(start);
    let cur = start;
    for (;;) {
      const next = (links.get(cur) ?? []).find((n) => !seen.has(n));
      if (next === undefined) break;
      seen.add(next);
      out.push(next);
      cur = next;
    }
    return out;
  };
  // Start from chain ends first so open curves come out whole.
  const order = [...links.keys()].sort((p, q) => links.get(p)!.length - links.get(q)!.length);
  for (const start of order) {
    if (seen.has(start)) continue;
    let ids = walk(start);
    // An open chain may have been entered from the middle; extend backwards.
    const back = (links.get(start) ?? []).find((n) => !seen.has(n));
    if (back !== undefined) {
      const rest = walk(back);
      ids = rest.reverse().concat(ids);
    }
    chains.push(ids.map((k) => points.get(k)!));
  }
  return chains.sort((p, q) => q.length - p.length);
}

/** Resample a polyline (flat xyz) to points spaced `step` apart, as EdgePoints are uneven. */
export function chainLength(xyz: Float32Array) {
  let len = 0;
  for (let i = 3; i < xyz.length; i += 3) {
    len += Math.hypot(xyz[i] - xyz[i - 3], xyz[i + 1] - xyz[i - 2], xyz[i + 2] - xyz[i - 1]);
  }
  return len;
}
