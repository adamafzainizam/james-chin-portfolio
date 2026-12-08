// Stub. The real implementation (Three.js + GLB from Blender) replaces this.
export type Measure = { pogonionMm: number; labiomentalDeg: number };
export interface Hero {
  setProjection(mm: number): void;
  setCleft(on: boolean): void;
  setSkin(opacity: number): void;
  onMeasure(cb: (m: Measure) => void): void;
  dispose(): void;
}
export function mountHero(el: HTMLElement): Hero {
  let cb: (m: Measure) => void = () => {};
  el.dataset.stub = 'true';
  const emit = (mm: number) => cb({ pogonionMm: 38 + mm, labiomentalDeg: 132 - mm * 1.4 });
  return {
    setProjection: emit,
    setCleft() {},
    setSkin() {},
    onMeasure(f) { cb = f; emit(0); },
    dispose() {},
  };
}
