// On-device "Scan my face". This entry file is deliberately tiny: everything
// heavy (MediaPipe JS, wasm, model, the panel UI and its CSS) is loaded only
// when one of these functions is first called, so importing this module adds
// almost nothing to the page.
//
// Geometry contract (see geometry.ts for the full derivation):
// - positions: 468 x (X, Y, Z) metres. Right-handed, front = -Y, up = +Z,
//   +X = the subject's LEFT. Origin = midpoint of landmarks 234 and 454 (just
//   in front of the ears). Scale assumes a 63 mm interpupillary distance.
//   The head is frontalised (yaw, pitch and roll removed).
// - indices: 898 triangles from MediaPipe's canonical face mesh, wound
//   counter-clockwise when seen from the front.
// - uvs: position in `texture` (the captured frame cropped square around the
//   face), origin TOP-LEFT. In Three.js set texture.flipY = false.
// - texture: ImageBitmap, unmirrored (true view), at most 1024 px square.
//   The caller owns it and should call texture.close() when done with it.
// Privacy: no network requests leave this origin; no frame is stored.

import type { FaceMesh } from '../hero3d';
export type { FaceMesh };

/**
 * Open the scan panel inside `host` and resolve with the mesh when the visitor
 * chooses "Use this scan", or null if they close it. The camera, the model and
 * all intermediate images are released when the panel closes.
 * By default the panel is a modal overlay; pass { inline: true } to render it
 * in the flow of `host` without the backdrop and focus trap.
 */
export async function startScan(host: HTMLElement, opts?: { inline?: boolean }): Promise<FaceMesh | null> {
  const { runScanPanel } = await import('./ui');
  return runScanPanel(host, opts);
}

/**
 * Map a face from a still image. Resolves null when there is no face, more
 * than one face, or the model cannot load. Does not close `img`.
 */
export async function scanFromImage(img: ImageBitmap): Promise<FaceMesh | null> {
  const { analyseImage } = await import('./engine');
  const a = await analyseImage(img);
  return a.ok ? a.mesh : null;
}

/** URL of the bundled public-domain sample face (for callers that want their own fallback). */
export async function sampleFaceUrl(): Promise<string> {
  return (await import('./assets/sample-face.jpg?url')).default;
}
