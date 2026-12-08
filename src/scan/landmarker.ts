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

// MediaPipe Tasks 1.3.0 ships an unconditional usage logger that POSTs task
// type, version, platform and latency stats to https://odml.pa.googleapis.com
// every 60 s and on close() (seen in testing; no image or landmark data, but
// it is a third-party request and there is no opt-out option). It uses the
// global fetch, so a guard answers that one host locally with 204 and never
// lets it reach the network. It is installed once and touches no other URL.
const TELEMETRY_HOST = 'odml.pa.googleapis.com';
let fetchGuarded = false;
function guardTelemetry() {
  if (fetchGuarded) return;
  fetchGuarded = true;
  const real = globalThis.fetch;
  globalThis.fetch = function guardedFetch(this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    let host = '';
    try {
      host = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href).hostname;
    } catch { /* not a URL we can read: let it through */ }
    if (host === TELEMETRY_HOST) return Promise.resolve(new Response(null, { status: 204 }));
    return real.call(this, input, init);
  } as typeof fetch;
}

// MediaPipe's wasm writes glog lines and TFLite notices to the console (one as
// console.error). The page must keep a clean console, so while the landmarker
// is alive those specific lines are dropped. Anything else passes through.
const NOISE = /^(?:[IWE]\d{4} \d\d:\d\d:\d\d|INFO: |Graph (?:successfully started|finished closing)|OpenGL error checking)/;
let restoreConsole: (() => void) | null = null;
function quietConsole() {
  if (restoreConsole) return;
  const orig = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  const wrap = (fn: (...a: unknown[]) => void) => (...a: unknown[]) => {
    if (typeof a[0] === 'string' && NOISE.test(a[0])) return;
    fn.apply(console, a);
  };
  console.log = wrap(orig.log); console.info = wrap(orig.info);
  console.warn = wrap(orig.warn); console.error = wrap(orig.error);
  restoreConsole = () => { Object.assign(console, orig); restoreConsole = null; };
}

async function create(): Promise<FaceLandmarker> {
  const { FaceLandmarker } = await import('@mediapipe/tasks-vision');
  const fileset = { wasmLoaderPath: ASSETS.wasmLoaderPath, wasmBinaryPath: ASSETS.wasmBinaryPath };
  const opts = (delegate: 'CPU' | 'GPU') => ({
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
  guardTelemetry();
  quietConsole();
  // CPU (XNNPACK) by default: the landmark model is small, CPU is fast enough
  // for a live preview, and it avoids a second WebGL context next to the 3D
  // hero plus the GPU read-back stalls the GPU delegate causes.
  return FaceLandmarker.createFromOptions(fileset, opts('CPU'));
}

/** Take a reference to the shared landmarker. Pair every call with release(). */
export function acquire(): Promise<FaceLandmarker> {
  users++;
  instance ??= create().catch((e) => { instance = null; restoreConsole?.(); throw e; });
  return instance;
}

/** Drop a reference; the last one closes the landmarker and frees its GPU and wasm memory. */
export function release(): void {
  users = Math.max(0, users - 1);
  if (users > 0 || !instance) return;
  const p = instance;
  instance = null;
  p.then((l) => l.close()).catch(() => {}).finally(() => { if (!instance) restoreConsole?.(); });
}

async function setMode(l: FaceLandmarker, m: Mode) {
  if (mode === m) return;
  await l.setOptions({ runningMode: m });
  mode = m;
}

export async function detectImage(l: FaceLandmarker, img: TexImageSource): Promise<FaceLandmarkerResult> {
  await setMode(l, 'IMAGE');
  return l.detect(img);
}

export async function detectVideo(l: FaceLandmarker, video: TexImageSource, t: number): Promise<FaceLandmarkerResult> {
  await setMode(l, 'VIDEO');
  return l.detectForVideo(video, t);
}
