import type { LateralParams, FrontalParams } from './profile';

// Selected work. Each pair is rendered in Blender from a synthetic model and
// shipped as public/work/<slug>-before|after.avif with a .webp fallback
// (1600 x 2000, 4:5, the whole head and neck with margin). Until a pair is rendered, set `rendered: false` and the
// compare shows a generated profile drawing instead, so no request 404s.
export interface WorkPair {
  slug: string;
  rendered: boolean;
  alt: { before: string; after: string };
  /** where the divider starts, in percent; front views start left of the midline so the chin shows 'after' */
  start?: number;
  /** placeholder drawing used until the renders exist */
  draw:
    | { view: 'lateral'; before: LateralParams; after: LateralParams; cut?: boolean }
    | { view: 'frontal'; before: FrontalParams; after: FrontalParams; cleft?: boolean };
}

export const WORK: Record<string, WorkPair> = {
  six: {
    slug: 'six-millimetres',
    rendered: true,
    alt: {
      before: 'Side profile of a synthetic model with the chin set behind the lower lip.',
      after: 'The same profile with the chin brought six millimetres forward.',
    },
    draw: { view: 'lateral', before: { proj: -4, fold: 1 }, after: { proj: 2, fold: -0.5 }, cut: true },
  },
  midline: {
    slug: 'midline',
    start: 30,
    rendered: true,
    alt: {
      before: 'Front view of a synthetic model with a smooth chin.',
      after: 'The same face with a shallow chin cleft on the midline.',
    },
    draw: { view: 'frontal', before: {}, after: {}, cleft: true },
  },
  door: {
    slug: 'revolving-door',
    start: 30,
    rendered: true,
    alt: {
      before: 'Front view of a synthetic model with the chin pushed to one side.',
      after: 'The same face with the chin back on the midline.',
    },
    draw: { view: 'frontal', before: { shift: 5 }, after: { shift: 0 } },
  },
  durian: {
    slug: 'durian',
    rendered: true,
    alt: {
      before: 'Side profile of a synthetic model with a flattened, shortened chin.',
      after: 'The same profile with the chin rebuilt to its earlier height and projection.',
    },
    draw: { view: 'lateral', before: { proj: -3, drop: -3, fold: -1 }, after: { proj: 0, drop: 0 }, cut: true },
  },
};
