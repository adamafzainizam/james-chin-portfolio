import type { LateralParams } from './profile';

// Selected work. Each pair is rendered in Blender from a synthetic model and
// shipped as public/work/<slug>-before|after.avif with a .webp fallback
// (1600 x 2000, 4:5). Until a pair is rendered, set `rendered: false` and the
// compare shows a generated profile drawing instead, so no request 404s.
export interface WorkPair {
  slug: string;
  rendered: boolean;
  alt: { before: string; after: string };
  /** placeholder drawing used until the renders exist */
  draw:
    | { view: 'lateral'; before: LateralParams; after: LateralParams; cut?: boolean }
    | { view: 'frontal'; before: { cleft: false }; after: { cleft: true } };
}

export const WORK: Record<string, WorkPair> = {
  six: {
    slug: 'six-millimetres',
    rendered: false,
    alt: {
      before: 'Side profile of a synthetic model with the chin set behind the lower lip.',
      after: 'The same profile with the chin brought six millimetres forward.',
    },
    draw: { view: 'lateral', before: { proj: -4, fold: 1 }, after: { proj: 2, fold: -0.5 }, cut: true },
  },
  less: {
    slug: 'less-exactly',
    rendered: false,
    alt: {
      before: 'Side profile of a synthetic model with a prominent chin.',
      after: 'The same profile with the chin reduced by four millimetres.',
    },
    draw: { view: 'lateral', before: { proj: 6, drop: 1, lip: -1 }, after: { proj: 2, drop: 1, lip: -1 } },
  },
  lipline: {
    slug: 'lip-line',
    rendered: false,
    alt: {
      before: 'Side profile of a synthetic model with a short, retruded chin.',
      after: 'The same profile with the chin advanced to the line of the lower lip.',
    },
    draw: { view: 'lateral', before: { proj: -5, drop: -2, neck: 2 }, after: { proj: 0, drop: 0, neck: 2 } },
  },
  midline: {
    slug: 'midline',
    rendered: false,
    alt: {
      before: 'Front view of a synthetic model with a smooth chin.',
      after: 'The same face with a shallow chin cleft on the midline.',
    },
    draw: { view: 'frontal', before: { cleft: false }, after: { cleft: true } },
  },
};
