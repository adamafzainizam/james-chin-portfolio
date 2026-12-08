// A small interruptible spring. It always starts from the current presentation
// value and keeps its velocity when the target changes mid-flight, so a new
// key press or a grab never produces a jump.
//
// Parameters follow Apple's designer-facing pair: damping ratio (1 = no
// overshoot) and response (seconds to roughly reach the target).

export interface Spring {
  readonly value: number;
  set(target: number, opts?: { velocity?: number }): void;
  jump(value: number): void;
  stop(): void;
}

export function spring(
  initial: number,
  onUpdate: (v: number) => void,
  { damping = 1, response = 0.35 } = {},
): Spring {
  let value = initial;
  let velocity = 0;
  let target = initial;
  let raf = 0;
  let last = 0;
  const k = (2 * Math.PI / response) ** 2;
  const c = 4 * Math.PI * damping / response;

  const tick = (now: number) => {
    // Clamp dt so a background tab does not explode the integration.
    const dt = Math.min(0.032, (now - last) / 1000 || 0.016);
    last = now;
    const accel = -k * (value - target) - c * velocity;
    velocity += accel * dt;
    value += velocity * dt;
    if (Math.abs(velocity) < 0.01 && Math.abs(value - target) < 0.01) {
      value = target;
      velocity = 0;
      raf = 0;
      onUpdate(value);
      return;
    }
    onUpdate(value);
    raf = requestAnimationFrame(tick);
  };

  return {
    get value() { return value; },
    set(t, opts) {
      target = t;
      if (opts?.velocity !== undefined) velocity = opts.velocity;
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
    },
    jump(v) {
      cancelAnimationFrame(raf); raf = 0;
      value = target = v; velocity = 0;
      onUpdate(v);
    },
    stop() { cancelAnimationFrame(raf); raf = 0; velocity = 0; },
  };
}
