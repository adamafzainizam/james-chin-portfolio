// Orbit with damping and limits that keep the face the subject, plus an idle
// pendulum (a slow swing either side of the planning view, never a spin) that
// stops for good at the first interaction.

import { type PerspectiveCamera, Spherical, Vector3 } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BASE_AZIMUTH, BASE_POLAR, ORBIT_TARGET } from './stage';

const deg = Math.PI / 180;

export function createOrbit(camera: PerspectiveCamera, canvas: HTMLCanvasElement, distance: number) {
  const c = new OrbitControls(camera, canvas);
  c.target.copy(ORBIT_TARGET);
  c.enableDamping = true;
  c.dampingFactor = 0.075;
  c.enablePan = false;
  // Plain wheel scrolls the page; pinch (ctrl+wheel) and ctrl/cmd+wheel zoom.
  c.enableZoom = false;
  c.zoomSpeed = 0.6;
  c.rotateSpeed = 0.65;
  c.minPolarAngle = 58 * deg;
  c.maxPolarAngle = 112 * deg;
  c.minAzimuthAngle = -150 * deg;
  c.maxAzimuthAngle = 70 * deg;
  placeCamera(camera, distance, BASE_AZIMUTH, BASE_POLAR);
  setDistanceLimits(c, distance);
  c.update();
  // Vertical swipes still scroll the page on touch; horizontal ones orbit.
  canvas.style.touchAction = 'pan-y';
  return c;
}

export function setDistanceLimits(c: OrbitControls, distance: number) {
  c.minDistance = distance * 0.5;
  c.maxDistance = distance * 1.3;
}

export function placeCamera(camera: PerspectiveCamera, distance: number, azimuth: number, polar: number) {
  const s = new Spherical(distance, polar, azimuth);
  camera.position.copy(ORBIT_TARGET).add(new Vector3().setFromSpherical(s));
  camera.lookAt(ORBIT_TARGET);
}

export class Pendulum {
  active: boolean;
  private t = 0;

  constructor(enabled: boolean, private amplitude = 24 * deg, private period = 17) {
    this.active = enabled;
  }

  stop() { this.active = false; }

  /** Swing the camera around the orbit target, keeping its distance and height. */
  step(dt: number, camera: PerspectiveCamera, controls: OrbitControls) {
    if (!this.active) return false;
    this.t += dt;
    // Ease the swing in so the first frames do not lurch.
    const ramp = Math.min(1, this.t / 3);
    const amp = this.amplitude * ramp * ramp * (3 - 2 * ramp);
    const offset = camera.position.clone().sub(controls.target);
    const s = new Spherical().setFromVector3(offset);
    s.theta = BASE_AZIMUTH + amp * Math.sin((this.t / this.period) * Math.PI * 2);
    camera.position.copy(controls.target).add(offset.setFromSpherical(s));
    camera.lookAt(controls.target);
    return true;
  }
}
