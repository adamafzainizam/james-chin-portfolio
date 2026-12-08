// The 3D planning studio: Blender skull, mandible and translucent skin, with
// morph-target chin edits, a planning overlay and direct-manipulation handles.
// This module is imported lazily after first paint. mountHero() returns at
// once; the model loads in the background and the canvas is appended to `el`
// only after the first complete frame (el.dataset.ready = 'true' then).
// Without WebGL, or if the model fails to load, el.dataset.webgl is set to
// 'unavailable', a bubbling 'hero:unavailable' event fires on `el`, and every
// Hero method is a safe no-op.

import { Studio } from './studio';

export type Measure = {
  /** Persona baseline 38 mm below the lower lip, plus the planned projection. */
  pogonionMm: number;
  /** 132 degrees at neutral; the change is measured on the morphed soft-tissue profile. */
  labiomentalDeg: number;
  /** Extensions, optional so older consumers still type-check. */
  projectionMm?: number;
  cleft?: boolean;
  /** Lower face height change, mm: positive lengthens (the chin moves down). */
  heightMm?: number;
  /** Lateral chin shift, mm: positive towards the subject's left. */
  shiftMm?: number;
  /** Width between the two gonions on the bone, mm. */
  bigonialMm?: number;
};

type GonionMove = { x: number; y: number; z: number };
/** The plan as edited in 3D, in mm. Gonion axes: x outward, y up, z forward. */
export type PlanState = {
  projectionMm: number; heightMm: number; shiftMm: number; cleft: boolean;
  gonionL: GonionMove; gonionR: GonionMove;
};

export interface Hero {
  setHandlesVisible(on: boolean): void;
  undo(): void; redo(): void; reset(): void; snapshot(): Promise<Blob>;
  setProjection(mm: number): void;
  setCleft(on: boolean): void;
  setSkin(opacity: number): void;
  setBone(opacity: number): void;
  /** Called with the plan's measurements whenever they change, at most once per frame. */
  onMeasure(cb: (m: Measure) => void): void;
  /** Called after changes that start in 3D (handle drags, keys, undo, redo, reset) and after setCleft. */
  onState(cb: (s: PlanState) => void): void;
  dispose(): void;
}

function unavailable(el: HTMLElement): Hero {
  el.dataset.webgl = 'unavailable';
  el.dispatchEvent(new CustomEvent('hero:unavailable', { bubbles: true }));
  const noop = () => {};
  return {
    setHandlesVisible: noop, undo: noop, redo: noop, reset: noop,
    snapshot: async () => new Blob(), setProjection: noop, setCleft: noop, setSkin: noop, setBone: noop,
    onMeasure: noop, onState: noop, dispose: noop,
  };
}

export function mountHero(el: HTMLElement): Hero {
  let studio: Studio;
  try {
    studio = new Studio(el);
  } catch {
    return unavailable(el);
  }
  if (import.meta.env.DEV) (el as HTMLElement & { __studio?: Studio }).__studio = studio;
  let failed = false;
  studio.ready.catch((err) => {
    failed = true;
    studio.dispose();
    unavailable(el);
    if (import.meta.env.DEV) console.info('hero3d: model unavailable', err);
  });
  const live = (fn: () => void) => () => { if (!failed) fn(); };
  return {
    setProjection: (mm) => { if (!failed) studio.setPlan({ projection: mm }, 'soon'); },
    setCleft: (on) => {
      if (failed) return;
      studio.setPlan({ cleft: on }, 'now');
      studio.emitState();
    },
    setSkin: (o) => { if (!failed) studio.setSkin(o); },
    setBone: (o) => { if (!failed) studio.setBone(o); },
    setHandlesVisible: (on) => { if (!failed) studio.setHandlesVisible(on); },
    onMeasure: (cb) => studio.onMeasure(cb),
    onState: (cb) => studio.onState(cb),
    undo: live(() => studio.undo()),
    redo: live(() => studio.redo()),
    reset: live(() => studio.reset()),
    snapshot: () => (failed ? Promise.resolve(new Blob()) : studio.snapshot()),
    dispose: () => studio.dispose(),
  };
}
