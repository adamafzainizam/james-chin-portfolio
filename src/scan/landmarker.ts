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

// PRIVACY MEASURE, not a workaround for a bug.
// MediaPipe Tasks 1.3.0 contains a usage logger with no opt-out setting. It
// POSTs task type, library version, platform and latency figures (no image,
// no landmarks) to https://odml.pa.googleapis.com/v1/log every 60 s and when
// the landmarker closes, using the global fetch. This site promises that the
// scan makes no third-party requests, so while the landmarker is loaded fetch
// is wrapped: a request to that one host is answered locally with an empty
// 204 and never reaches the network. Every other URL goes to the real fetch
// unchanged. The wrapper is installed when the landmarker is created and
// removed (the original fetch restored) after it is closed. If loading fails
// part way, the wrapper stays, because MediaPipe's logger timer may already
// be running with no close() to stop it.
const TELEMETRY_HOST = 'odml.pa.googleapis.com';
let realFetch: typeof fetch | null = null;
let guardedFetch: typeof fetch | null = null;
function installTelemetryGuard() {
  if (guardedFetch) return;
  const real = globalThis.fetch;
  realFetch = real;
  guardedFetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    let host = '';
    try {
      host = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href).hostname;
    } catch { /* not a URL that can be read: pass it through */ }
    if (host === TELEMETRY_HOST) return Promise.resolve(new Response(null, { status: 204 }));
    return real.call(this, input, init);
  } as typeof fetch;
  globalThis.fetch = guardedFetch;
}
function removeTelemetryGuard() {
  if (!guardedFetch || !realFetch) return;
  // only restore if nobody else has wrapped fetch on top since
  if (globalThis.fetch === guardedFetch) globalThis.fetch = realFetch;
  guardedFetch = realFetch = null;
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
  installTelemetryGuard();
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
  p.then((l) => {
    l.close(); // flushes MediaPipe's logger, still caught by the guard
    // restore after the flush's fetch call has been made
    setTimeout(() => { if (!instance) { removeTelemetryGuard(); restoreConsole?.(); } }, 0);
  }).catch(() => { if (!instance) restoreConsole?.(); });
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
