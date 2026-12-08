export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** Run after first paint and when the main thread is quiet. */
export function whenIdle(fn: () => void, timeout = 2000) {
  const go = () => ('requestIdleCallback' in window
    ? requestIdleCallback(fn, { timeout })
    : setTimeout(fn, 200));
  if (document.readyState === 'complete') go();
  else addEventListener('load', go, { once: true });
}

export function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
