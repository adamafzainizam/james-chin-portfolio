// Lazy, self-hosted MediaPipe Face Landmarker. Everything (the JS bundle, the
// wasm runtime and the model) comes from this origin: the JS via a dynamic
// import, the wasm and model from public/mediapipe/. No third-party requests.

import type { FaceLandmarker, FaceLandmarkerResult } from '@mediapipe/tasks-vision';

const BASE = `${import.meta.env.BASE_URL}mediapipe/`;
export const ASSETS = {
  wasmLoaderPath: `${BASE}wasm/vision_wasm_internal.js`,
  wasmBinaryPath: `${BASE}wasm/vision_wasm_internal.wasm`,
  model: `${BASE}face_landmarker.task`,
};

type Mode = 'IMAGE' | 'VIDEO';
let instance: Promise<FaceLandmarker> | null = null;
let mode: Mode = 'IMAGE';
let users = 0;

async function create(): Promise<FaceLandmarker> {
  const { FaceLandmarker } = await import('@mediapipe/tasks-vision');
  const fileset = { wasmLoaderPath: ASSETS.wasmLoaderPath, wasmBinaryPath: ASSETS.wasmBinaryPath };
  const opts = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: ASSETS.model, delegate },
    runningMode: 'IMAGE' as const,
    numFaces: 2, // 2 so that a second face can be reported, not silently ignored
    minFaceDetectionConfidence: 0.5,
    minFacePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
    outputFaceBlendshapes: false,
    outputFacialTransformationMatrixes: false,
  });
  mode = 'IMAGE';
  try {
    return await FaceLandmarker.createFromOptions(fileset, opts('GPU'));
  } catch {
    // No WebGL2 / GPU delegate (some headless and older browsers): CPU works everywhere wasm does.
    return await FaceLandmarker.createFromOptions(fileset, opts('CPU'));
  }
}

/** Take a reference to the shared landmarker. Pair every call with release(). */
export function acquire(): Promise<FaceLandmarker> {
  users++;
  instance ??= create().catch((e) => { instance = null; throw e; });
  return instance;
}

/** Drop a reference; the last one closes the landmarker and frees its GPU and wasm memory. */
export function release(): void {
  users = Math.max(0, users - 1);
  if (users > 0 || !instance) return;
  const p = instance;
  instance = null;
  p.then((l) => l.close()).catch(() => {});
}

async function setMode(l: FaceLandmarker, m: Mode) {
  if (mode === m) return;
  await l.setOptions({ runningMode: m });
  mode = m;
}

export async function detectImage(l: FaceLandmarker, img: ImageBitmap | HTMLCanvasElement | HTMLImageElement): Promise<FaceLandmarkerResult> {
  await setMode(l, 'IMAGE');
  return l.detect(img);
}

export async function detectVideo(l: FaceLandmarker, video: HTMLVideoElement, t: number): Promise<FaceLandmarkerResult> {
  await setMode(l, 'VIDEO');
  return l.detectForVideo(video, t);
}
