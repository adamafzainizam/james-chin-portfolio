// Dev-only harness for src/scan (served by `vite` at /src/scan/dev.html; not in
// the production build). Results are exposed on window.__scan for automation.
import { scanFromImage, startScan, sampleFaceUrl, type FaceMesh } from './index';
import { analyseImage } from './engine';
import { CHIN_IDX, JAW_IDX } from './indices';

declare global { interface Window { __scan: Record<string, unknown> } }
window.__scan = {};
const out = document.getElementById('out')!;
const $ = (id: string) => document.getElementById(id) as HTMLCanvasElement;

function summary(m: FaceMesh) {
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < 468; i++) { minY = Math.min(minY, m.positions[i * 3 + 1]); maxY = Math.max(maxY, m.positions[i * 3 + 1]); }
  const p = (i: number) => [...m.positions.slice(i * 3, i * 3 + 3)].map((v) => +(v * 1000).toFixed(1));
  return {
    vertices: m.positions.length / 3, triangles: m.indices.length / 3, uvs: m.uvs.length / 2,
    texture: `${m.texture.width}x${m.texture.height}`,
    jawWidthMm: +(m.jawWidthM * 1000).toFixed(1), chinHeightMm: +(m.chinHeightM * 1000).toFixed(1),
    depthRangeMm: +((maxY - minY) * 1000).toFixed(1),
    noseTipMm: p(1), mentonMm: p(152), foreheadMm: p(10), faceRightMm: p(234), faceLeftMm: p(454),
    uvRange: [Math.min(...m.uvs), Math.max(...m.uvs)].map((v) => +v.toFixed(3)),
  };
}

function drawDebug(img: ImageBitmap, lm: { x: number; y: number }[]) {
  const c = $('debug');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  g.font = '9px monospace';
  for (let i = 0; i < 468; i++) {
    const chin = CHIN_IDX.includes(i), jaw = JAW_IDX.includes(i);
    g.fillStyle = chin ? '#F0714F' : jaw ? '#3F8F78' : 'rgba(230,235,231,0.55)';
    g.beginPath(); g.arc(lm[i].x * img.width, lm[i].y * img.height, chin || jaw ? 3 : 1.4, 0, 7); g.fill();
    if (chin || jaw) g.fillText(String(i), lm[i].x * img.width + 3, lm[i].y * img.height - 3);
  }
}

/** Affine-map each textured triangle from the texture into a 2D projection. */
function drawMesh(c: HTMLCanvasElement, m: FaceMesh, axisH: 0 | 1, flipH: boolean, textured: boolean) {
  const g = c.getContext('2d')!;
  g.fillStyle = '#151D1A'; g.fillRect(0, 0, c.width, c.height);
  const S = c.width / 0.24; // 24 cm across
  const px = (i: number) => (flipH ? -1 : 1) * m.positions[i * 3 + axisH] * S + c.width / 2;
  const py = (i: number) => -m.positions[i * 3 + 2] * S + c.height / 2;
  const T = m.texture;
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, d] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
    if (textured) {
      // back-face cull in front view (CCW from the front, screen y down => cross < 0)
      const cross = (px(b) - px(a)) * (py(d) - py(a)) - (py(b) - py(a)) * (px(d) - px(a));
      if (cross > 0) continue;
      const u = (i: number) => m.uvs[i * 2] * T.width, v = (i: number) => m.uvs[i * 2 + 1] * T.height;
      const [u0, v0, u1, v1, u2, v2] = [u(a), v(a), u(b), v(b), u(d), v(d)];
      const [x0, y0, x1, y1, x2, y2] = [px(a), py(a), px(b), py(b), px(d), py(d)];
      const den = u0 * (v1 - v2) + u1 * (v2 - v0) + u2 * (v0 - v1);
      if (!den) continue;
      const A = (x0 * (v1 - v2) + x1 * (v2 - v0) + x2 * (v0 - v1)) / den;
      const B = (y0 * (v1 - v2) + y1 * (v2 - v0) + y2 * (v0 - v1)) / den;
      const C = (x0 * (u2 - u1) + x1 * (u0 - u2) + x2 * (u1 - u0)) / den;
      const D = (y0 * (u2 - u1) + y1 * (u0 - u2) + y2 * (u1 - u0)) / den;
      const E = (x0 * (u1 * v2 - u2 * v1) + x1 * (u2 * v0 - u0 * v2) + x2 * (u0 * v1 - u1 * v0)) / den;
      const F = (y0 * (u1 * v2 - u2 * v1) + y1 * (u2 * v0 - u0 * v2) + y2 * (u0 * v1 - u1 * v0)) / den;
      g.save();
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.lineTo(x2, y2); g.closePath();
      g.lineWidth = 0.6; g.strokeStyle = 'rgba(0,0,0,0)'; g.clip();
      g.setTransform(A, B, C, D, E, F);
      g.drawImage(T, 0, 0);
      g.restore();
    } else {
      g.strokeStyle = 'rgba(63,143,120,0.6)';
      g.beginPath(); g.moveTo(px(a), py(a)); g.lineTo(px(b), py(b)); g.lineTo(px(d), py(d)); g.closePath(); g.stroke();
    }
  }
  g.fillStyle = '#F0714F';
  for (const i of m.chinIdx) { g.beginPath(); g.arc(px(i), py(i), 2, 0, 7); g.fill(); }
}

function drawTex(m: FaceMesh) {
  const c = $('tex'), g = c.getContext('2d')!;
  g.drawImage(m.texture, 0, 0, c.width, c.height);
  g.fillStyle = '#F0714F';
  for (let i = 0; i < 468; i++) g.fillRect(m.uvs[i * 2] * c.width - 1, m.uvs[i * 2 + 1] * c.height - 1, 2, 2);
}

function show(m: FaceMesh, label: string) {
  // the front view is drawn as seen by a viewer facing the subject: subject's left (+X) on screen right
  drawMesh($('front'), m, 0, false, true);
  drawMesh($('side'), m, 1, false, false);
  drawTex(m);
  const s = summary(m);
  window.__scan[label] = s;
  out.textContent = `${label}\n${JSON.stringify(s, null, 2)}`;
}

async function runImage(img: ImageBitmap, label: string) {
  const t0 = performance.now();
  const a = await analyseImage(img);
  const ms = Math.round(performance.now() - t0);
  if (!a.ok) { window.__scan[label] = { ok: false, reason: a.reason, faces: a.faces, ms }; out.textContent = `${label}: ${a.reason} (${a.faces} faces)`; return; }
  drawDebug(img, a.landmarks);
  show(a.mesh, label);
  (window.__scan[label] as Record<string, unknown>).pose = a.geometry.pose;
  (window.__scan[label] as Record<string, unknown>).lighting = a.lighting;
  (window.__scan[label] as Record<string, unknown>).ms = ms;
}

document.getElementById('sample')!.addEventListener('click', async () => {
  const img = await createImageBitmap(await (await fetch(await sampleFaceUrl())).blob());
  const viaPublic = await scanFromImage(img);
  window.__scan.publicApi = viaPublic ? 'mesh' : null;
  viaPublic?.texture.close();
  await runImage(img, 'sample');
});
document.getElementById('file')!.addEventListener('change', async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) await runImage(await createImageBitmap(f), f.name);
});
document.getElementById('open')!.addEventListener('click', async () => {
  window.__scan.panel = 'open';
  const m = await startScan(document.body);
  window.__scan.panel = m ? 'mesh' : 'closed';
  if (m) show(m, 'camera');
});
// automation hook: run an image from a URL
(window as unknown as { __runUrl: (u: string, l: string) => Promise<void> }).__runUrl = async (u, l) =>
  runImage(await createImageBitmap(await (await fetch(u)).blob()), l);
