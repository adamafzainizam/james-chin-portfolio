// Renderer, camera, lights and the studio look. No downloads: the reflections
// come from three's procedural RoomEnvironment through PMREM.

import {
  Color, DirectionalLight, HemisphereLight, NeutralToneMapping, PerspectiveCamera, PMREMGenerator, Scene,
  SRGBColorSpace, type Texture, Vector3, WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export class WebGLUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('WebGL is not available');
    this.name = 'WebGLUnavailableError';
    this.cause = cause;
  }
}

export const FOV = 24;
/** The point the camera orbits: the lower face, not the middle of the skull. */
export const ORBIT_TARGET = new Vector3(0, -0.02, 0.03);
/** Profile facing screen-right, turned a little towards the viewer. */
export const BASE_AZIMUTH = (-64 * Math.PI) / 180;
export const BASE_POLAR = (84 * Math.PI) / 180;

export function createRenderer(canvas?: HTMLCanvasElement): WebGLRenderer {
  let r: WebGLRenderer;
  try {
    r = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (err) {
    throw new WebGLUnavailableError(err);
  }
  r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  r.setClearColor(0x000000, 0);
  r.outputColorSpace = SRGBColorSpace;
  r.toneMapping = NeutralToneMapping;
  r.toneMappingExposure = 0.85;
  return r;
}

/** True when the browser is rendering WebGL on the CPU (no GPU): SwiftShader, llvmpipe and friends. */
export function isSoftwareRenderer(r: WebGLRenderer): boolean {
  try {
    const gl = r.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}

export class Lighting {
  readonly key = new DirectionalLight(new Color('#FFF3E6'), 1.7);
  readonly rim = new DirectionalLight(new Color('#CFEDE2'), 2.2);
  readonly kick = new DirectionalLight(new Color('#FFE2D4'), 0.9);
  readonly fill = new HemisphereLight(new Color('#DCE8E3'), new Color('#1A2420'), 0.55);
  private env: Texture | null = null;

  constructor(private scene: Scene) {
    // Key from the front and above on the side facing the camera; rim from
    // behind for the edge of the skull; a low kick under the jaw line.
    this.key.position.set(-0.9, 1.1, 1.2);
    this.rim.position.set(0.7, 0.6, -1.1);
    this.kick.position.set(-0.6, -0.8, 0.6);
    scene.add(this.key, this.rim, this.kick, this.fill);
  }

  /** (Re)build the environment map. Also needed after a lost context comes back. */
  buildEnvironment(renderer: WebGLRenderer) {
    this.env?.dispose();
    const pmrem = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.env = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.32;
  }

  dispose() {
    this.env?.dispose();
    this.scene.environment = null;
  }
}

/**
 * Distance that fits a head-sized sphere in view, and a view offset that keeps
 * the head clear of the studio panel (bottom-right on wide stages, a bottom
 * sheet on narrow ones).
 */
export function frame(camera: PerspectiveCamera, w: number, h: number) {
  camera.aspect = w / h;
  const radius = 0.19;
  const vFov = (FOV * Math.PI) / 180;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  const wide = camera.aspect > 0.95;
  const fill = wide ? 0.9 : 0.8;
  const dist = radius / Math.sin(Math.min(vFov, hFov) / 2) / fill;
  if (wide) camera.setViewOffset(w, h, w * 0.13, h * 0.1, w, h);
  else camera.setViewOffset(w, h, 0, h * 0.16, w, h);
  camera.updateProjectionMatrix();
  return dist;
}
