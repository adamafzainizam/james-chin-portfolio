// Turns one frame plus its landmarks into a FaceMesh. Shared by the camera
// flow (ui.ts) and scanFromImage.

import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import type { FaceMesh } from '../hero3d';
import { buildGeometry, faceCrop, type Landmark, type MeshGeometry } from './geometry';
import { acquire, detectImage, release } from './landmarker';

export type Failure = 'no-face' | 'multiple-faces' | 'model';
export type Lighting = 'ok' | 'dark' | 'bright' | 'flat';
export type Analysis =
  | { ok: true; mesh: FaceMesh; geometry: MeshGeometry; landmarks: Landmark[]; lighting: Lighting }
  | { ok: false; reason: Failure; faces: number };

/** Longest side of the returned texture. 1024 keeps detail and stays light on mobile GPUs. */
const TEXTURE_MAX = 1024;

/** Mean and spread of luminance inside a region, on a 48x48 sample. */
export function lightingOf(src: CanvasImageSource, sx: number, sy: number, size: number): Lighting {
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return 'ok';
  g.drawImage(src, sx, sy, size, size, 0, 0, 48, 48);
  const d = g.getImageData(0, 0, 48, 48).data;
  let sum = 0, sq = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    sum += y; sq += y * y;
  }
  const mean = sum / n, sd = Math.sqrt(Math.max(0, sq / n - mean * mean));
  if (mean < 55) return 'dark';
  if (mean > 215) return 'bright';
  if (sd < 14) return 'flat';
  return 'ok';
}

/** Build the FaceMesh from a frame that already has landmarks. */
export async function meshFromFrame(
  frame: CanvasImageSource & ImageBitmapSource, W: number, H: number,
  landmarks: Landmark[], depth?: Float32Array,
): Promise<{ mesh: FaceMesh; geometry: MeshGeometry; lighting: Lighting }> {
  const crop = faceCrop(landmarks, W, H);
  const out = Math.min(crop.size, TEXTURE_MAX);
  const texture = await createImageBitmap(frame, crop.sx, crop.sy, crop.size, crop.size, {
    resizeWidth: out, resizeHeight: out, resizeQuality: 'high',
  });
  const geometry = buildGeometry(landmarks, W, H, crop, depth);
  const { pose: _pose, ...g } = geometry;
  const mesh: FaceMesh = { ...g, texture };
  return { mesh, geometry, lighting: lightingOf(frame, crop.sx, crop.sy, crop.size) };
}

/** Run detection on a still image and build the mesh, with a reason on failure. */
export async function analyseImage(img: ImageBitmap, l?: FaceLandmarker): Promise<Analysis> {
  let own = false;
  try {
    if (!l) { l = await acquire(); own = true; }
  } catch {
    if (own || !l) release();
    return { ok: false, reason: 'model', faces: 0 };
  }
  try {
    const res = await detectImage(l, img);
    const faces = res.faceLandmarks.length;
    if (faces === 0) return { ok: false, reason: 'no-face', faces };
    if (faces > 1) return { ok: false, reason: 'multiple-faces', faces };
    const landmarks = res.faceLandmarks[0];
    const { mesh, geometry, lighting } = await meshFromFrame(img, img.width, img.height, landmarks);
    return { ok: true, mesh, geometry, landmarks, lighting };
  } finally {
    if (own) release();
  }
}
