// The editable plan and its undo history. Only committed edits are recorded
// (pointer release, a key press, a toggle), never the frames in between.

/** Every continuous axis of the plan, in millimetres. */
export const AXES = ['projection', 'height', 'shift', 'gLx', 'gLy', 'gLz', 'gRx', 'gRy', 'gRz'] as const;
export type Axis = (typeof AXES)[number];

/**
 * projection: chin forward (+) or back; height: lower face longer (+, the chin moves down) or
 * shorter; shift: chin towards the subject's left (+) or right; g{L,R}{x,y,z}: that jaw angle
 * outward (+x), up (+y), forward (+z).
 */
export type Plan = Record<Axis, number> & { cleft: boolean };
export const NEUTRAL: Plan = { projection: 0, height: 0, shift: 0, gLx: 0, gLy: 0, gLz: 0, gRx: 0, gRy: 0, gRz: 0, cleft: false };

/** Ranges in mm. Drags past an end meet a soft resistance and settle back on release. */
export const RANGE: Record<Axis, [number, number]> = {
  projection: [-12, 16],
  height: [-8, 8],
  shift: [-6, 6],
  gLx: [-12, 12], gLy: [-8, 8], gLz: [-8, 8],
  gRx: [-12, 12], gRy: [-8, 8], gRz: [-8, 8],
};
export const PROJECTION_MIN = RANGE.projection[0], PROJECTION_MAX = RANGE.projection[1];

export const same = (a: Plan, b: Plan) => a.cleft === b.cleft && AXES.every((k) => Math.abs(a[k] - b[k]) < 1e-6);

export class History {
  private past: Plan[] = [];
  private future: Plan[] = [];
  private committed: Plan = { ...NEUTRAL };

  /** Record `plan` as a step if it differs from the last committed plan. */
  commit(plan: Plan): boolean {
    if (same(plan, this.committed)) return false;
    this.past.push(this.committed);
    if (this.past.length > 100) this.past.shift();
    this.future.length = 0;
    this.committed = { ...plan };
    return true;
  }

  /** `current` may hold an uncommitted edit; it is committed first so undo returns to it via redo. */
  undo(current: Plan): Plan | null {
    this.commit(current);
    const prev = this.past.pop();
    if (!prev) return null;
    this.future.push(this.committed);
    this.committed = prev;
    return { ...prev };
  }

  redo(): Plan | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(this.committed);
    this.committed = next;
    return { ...next };
  }
}
