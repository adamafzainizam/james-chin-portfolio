// The editable plan and its undo history. Only committed edits are recorded
// (pointer release, a key press, a toggle), never the frames in between.

/** Every axis of the plan, in millimetres. The two gonions are one mirrored pair. */
export const AXES = ['projection', 'height', 'shift', 'gx', 'gy', 'gz', 'cleft'] as const;
export type Axis = (typeof AXES)[number];

/**
 * projection: chin forward (+) or back; height: lower face longer (+, the chin moves down) or
 * shorter; shift: chin towards the subject's left (+) or right; gx, gy, gz: both jaw angles
 * outward (+x, mirrored), up (+y), forward (+z); cleft: chin cleft depth on the bone.
 */
export type Plan = Record<Axis, number>;
export const NEUTRAL: Plan = { projection: 0, height: 0, shift: 0, gx: 0, gy: 0, gz: 0, cleft: 0 };

/** Ranges in mm. Drags past an end meet a soft resistance and settle back on release. */
export const RANGE: Record<Axis, [number, number]> = {
  projection: [-12, 16],
  height: [-8, 8],
  shift: [-6, 6],
  gx: [-12, 12], gy: [-8, 8], gz: [-8, 8],
  cleft: [0, 3.5],
};
/** Chin cleft depth the switch turns on (the Midline case figure). */
export const CLEFT_ON_MM = 2;
/** Bone groove depth of the Cleft key at influence 1 (tools/blender/keys.py). */
export const CLEFT_KEY_MM = 2.4;
export const PROJECTION_MIN = RANGE.projection[0], PROJECTION_MAX = RANGE.projection[1];

export const same = (a: Plan, b: Plan) => AXES.every((k) => Math.abs(a[k] - b[k]) < 1e-6);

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
