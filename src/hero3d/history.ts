// The editable plan and its undo history. Only committed edits are recorded
// (pointer release, a key press, a toggle), never the frames in between.

export type Plan = { projection: number; cleft: boolean; jaw: number };
export const NEUTRAL: Plan = { projection: 0, cleft: false, jaw: 0 };

export const PROJECTION_MIN = -6, PROJECTION_MAX = 10;
/** Gonial width change per side, mm. Negative narrows. */
export const JAW_MIN = -3.5, JAW_MAX = 7;

const same = (a: Plan, b: Plan) =>
  Math.abs(a.projection - b.projection) < 1e-6 && a.cleft === b.cleft && Math.abs(a.jaw - b.jaw) < 1e-6;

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
