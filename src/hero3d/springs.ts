// A damped spring described the way Apple describes them: a damping ratio
// (1 = no overshoot, below 1 = overshoot) and a response in seconds (roughly
// how long it takes to get there). Mass is 1, so
//   stiffness = (2π / response)²,  damping = 4π · ratio / response.
// Springs are interruptible by construction: retargeting keeps the current
// value and velocity, so a grab mid-flight never jumps.

export class Spring {
  value: number;
  velocity = 0;
  target: number;
  private k = 0;
  private c = 0;

  constructor(value: number, public ratio = 1, public response = 0.4, private epsilon = 1e-4) {
    this.value = value;
    this.target = value;
    this.configure(ratio, response);
  }

  configure(ratio: number, response: number) {
    this.ratio = ratio;
    this.response = response;
    this.k = (2 * Math.PI / response) ** 2;
    this.c = (4 * Math.PI * ratio) / response;
  }

  /** Jump without animating (drag tracking, reduced motion). */
  set(v: number) {
    this.value = this.target = v;
    this.velocity = 0;
  }

  get settled() {
    return Math.abs(this.target - this.value) < this.epsilon && Math.abs(this.velocity) < this.epsilon * 10;
  }

  /** Advance by dt seconds. Returns true while still moving. */
  step(dt: number): boolean {
    if (this.settled) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    // Fixed small substeps keep the integration stable at any frame rate.
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = -this.k * (this.value - this.target) - this.c * this.velocity;
      this.velocity += a * h;
      this.value += this.velocity * h;
    }
    return true;
  }
}

/** Progressive resistance past a bound, so the edge reads as soft, not frozen. */
export function rubberband(value: number, min: number, max: number, dimension: number, constant = 0.55) {
  const band = (over: number) => (over * dimension * constant) / (dimension + constant * Math.abs(over));
  if (value < min) return min - band(min - value);
  if (value > max) return max + band(value - max);
  return value;
}
