// The "Scan my face" panel: camera preview, live landmark overlay, alignment
// guide, 3-2-1 capture, review, and every failure path with a sample-face
// fallback. Loaded on demand by src/scan/index.ts.

import './scan.css';
import type { FaceLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { FaceMesh } from '../hero3d';
import xIcon from '@phosphor-icons/core/regular/x.svg?raw';
import cameraIcon from '@phosphor-icons/core/regular/camera.svg?raw';
import retryIcon from '@phosphor-icons/core/regular/arrow-counter-clockwise.svg?raw';
import checkIcon from '@phosphor-icons/core/regular/check.svg?raw';
import sampleUrl from './assets/sample-face.jpg?url';
import { CANONICAL_TRIS } from './canonical';
import { analyseImage, distinctFaces, lightingOf, meshFromFrame, type Lighting } from './engine';
import { CHIN_IDX, JAW_IDX, LM } from './indices';
import { acquire, detectVideo, release } from './landmarker';

type ErrorKind = 'denied' | 'no-camera' | 'busy' | 'insecure' | 'model' | 'no-face' | 'multiple-faces';
type Hint = 'searching' | 'multiple' | 'far' | 'near' | 'centre' | 'turned' | 'dark' | 'bright' | 'flat' | 'ready';

// Visible copy. Plain sentences, no exclamation marks, no dashes as punctuation.
const COPY = {
  title: 'Scan my face',
  privacy: 'Runs in your browser. Nothing is uploaded or stored.',
  loading: 'Loading the face model, about 19 MB.',
  starting: 'Waiting for the camera.',
  capture: 'Capture in 3 seconds',
  cancel: 'Cancel',
  retry: 'Retry',
  use: 'Use this scan',
  sample: 'Try a sample face',
  tryAgain: 'Try again',
  close: 'Close',
  counting: 'Capturing in 3 seconds. Hold still.',
  note: 'Face-mapped from one camera frame. An estimate, not a medical scan.',
  noteSample: 'Face-mapped from one photograph of a sculpture. An estimate, not a medical scan.',
  mapped: 'Face mapped.',
  mappedSample: 'Sample face mapped.',
  nextStep: 'Next: explore projection on this face and compare to reference.',
  sampleCredit: 'Sample: marble portrait head of a woman, Roman, early 3rd century CE. The Metropolitan Museum of Art, public domain.',
  hints: {
    searching: 'Looking for a face. Centre yours in the outline.',
    multiple: 'More than one face in view. This works one face at a time.',
    far: 'Move a little closer.',
    near: 'Move back a little.',
    centre: 'Centre your face in the outline.',
    turned: 'Look straight at the camera.',
    dark: 'Too dark. Face a window or a lamp.',
    bright: 'Too bright. Step out of direct light.',
    flat: 'The light is flat. Try facing a window.',
    ready: 'Face found. Hold still, then capture.',
  } satisfies Record<Hint, string>,
  errors: {
    denied: 'Camera access is blocked. Allow it in your browser\'s site settings, then try again.',
    'no-camera': 'No camera found on this device.',
    busy: 'The camera is in use by another app. Close it, then try again.',
    insecure: 'The camera needs a secure (https) connection.',
    model: 'The face model did not load. Check your connection, then try again.',
    'no-face': 'No face found in that frame. Face the camera in even light, then try again.',
    'multiple-faces': 'More than one face in that frame. This works one face at a time.',
  } satisfies Record<ErrorKind, string>,
  lightingAfter: {
    dark: 'The frame was dark, so the texture will be too.',
    bright: 'The frame was very bright, so detail may be lost.',
    flat: 'The light was flat, so the depth estimate leans on the average face.',
  } as Partial<Record<Lighting, string>>,
};

const COUNTDOWN_S = 3;
const Z_EMA = 0.25; // weight of each new frame in the smoothed depth

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function button(label: string, kind: 'primary' | 'quiet', svg?: string): HTMLButtonElement {
  const b = el('button', `scan-btn scan-btn--${kind}`);
  b.type = 'button';
  b.innerHTML = (svg ? svg.replace('<svg ', '<svg aria-hidden="true" focusable="false" class="scan-icon" ') : '') + `<span></span>`;
  b.querySelector('span')!.textContent = label;
  return b;
}

/** Unique triangle edges, for drawing the wireframe. */
const EDGES: Uint16Array = (() => {
  const seen = new Set<number>();
  const out: number[] = [];
  for (let t = 0; t < CANONICAL_TRIS.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = CANONICAL_TRIS[t + k], b = CANONICAL_TRIS[t + (k + 1) % 3];
      const key = a < b ? a * 1000 + b : b * 1000 + a;
      if (!seen.has(key)) { seen.add(key); out.push(a, b); }
    }
  }
  return new Uint16Array(out);
})();

function cssVar(node: Element, name: string, fallback: string) {
  return getComputedStyle(node).getPropertyValue(name).trim() || fallback;
}

/** Draw the mesh wireframe, jaw contour and chin points onto a 2D context. */
export function drawLandmarks(g: CanvasRenderingContext2D, lm: { x: number; y: number }[], W: number, H: number, colours: { line: string; jaw: string; chin: string }, scale = 1) {
  g.save();
  g.lineWidth = 1 * scale;
  g.strokeStyle = colours.line;
  g.globalAlpha = 0.45;
  g.beginPath();
  for (let i = 0; i < EDGES.length; i += 2) {
    const a = lm[EDGES[i]], b = lm[EDGES[i + 1]];
    g.moveTo(a.x * W, a.y * H); g.lineTo(b.x * W, b.y * H);
  }
  g.stroke();
  g.globalAlpha = 1;
  g.lineWidth = 2 * scale;
  g.strokeStyle = colours.jaw;
  g.beginPath();
  JAW_IDX.forEach((i, k) => (k ? g.lineTo(lm[i].x * W, lm[i].y * H) : g.moveTo(lm[i].x * W, lm[i].y * H)));
  g.stroke();
  g.fillStyle = colours.chin;
  for (const i of CHIN_IDX) {
    g.beginPath();
    g.arc(lm[i].x * W, lm[i].y * H, 2.25 * scale, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

/** Where is the face relative to the frame, and is it usable? */
function hintFor(lm: NormalizedLandmark[], W: number, H: number): Hint {
  let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
  for (let i = 0; i < 468; i++) {
    const p = lm[i];
    if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
  }
  const faceH = (y1 - y0) * H, frameMin = Math.min(W, H);
  const rel = faceH / frameMin;
  if (rel < 0.42) return 'far';
  if (rel > 0.8) return 'near';
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  if (Math.abs(cx - 0.5) > 0.12 || Math.abs(cy - 0.5) > 0.14) return 'centre';
  // yaw: nose tip against the midpoint of the face sides, as a share of face width
  const r = lm[LM.faceRight], l = lm[LM.faceLeft], n = lm[LM.noseTip];
  const yaw = (n.x - (r.x + l.x) / 2) / Math.max(1e-3, l.x - r.x);
  // pitch: nose tip between eyes and chin
  const eyeY = (lm[LM.rightEyeOuter].y + lm[LM.leftEyeOuter].y) / 2;
  const pitch = (n.y - eyeY) / Math.max(1e-3, lm[LM.menton].y - eyeY);
  // roll: eye line slope
  const roll = Math.atan2((lm[LM.leftEyeOuter].y - lm[LM.rightEyeOuter].y) * H, (lm[LM.leftEyeOuter].x - lm[LM.rightEyeOuter].x) * W);
  if (Math.abs(yaw) > 0.09 || pitch < 0.28 || pitch > 0.6 || Math.abs(roll) > 0.18) return 'turned';
  return 'ready';
}

export interface ScanOptions { inline?: boolean }

export function runScanPanel(host: HTMLElement, opts: ScanOptions = {}): Promise<FaceMesh | null> {
  return new Promise((resolve) => {
    const opener = document.activeElement as HTMLElement | null;

    // ---------- DOM ----------
    const root = el('div', `scan-root${opts.inline ? ' scan-root--inline' : ''}`);
    const panel = el('section', 'scan-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', opts.inline ? 'false' : 'true');
    const uid = Math.random().toString(36).slice(2, 8);
    panel.setAttribute('aria-labelledby', `scan-title-${uid}`);
    panel.setAttribute('aria-describedby', `scan-privacy-${uid}`);
    panel.tabIndex = -1;

    const stage = el('div', 'scan-stage');
    stage.dataset.state = 'loading';
    const mirror = el('div', 'scan-mirror');
    const video = el('video', 'scan-video');
    video.muted = true; video.playsInline = true; video.autoplay = true;
    video.setAttribute('aria-hidden', 'true');
    const overlay = el('canvas', 'scan-overlay');
    overlay.setAttribute('aria-hidden', 'true');
    const still = el('canvas', 'scan-still');
    still.setAttribute('role', 'img');
    const guide = el('div', 'scan-guide');
    guide.setAttribute('aria-hidden', 'true');
    mirror.append(video, overlay, still, guide);
    const count = el('div', 'scan-count');
    count.setAttribute('aria-hidden', 'true');
    const stageMsg = el('p', 'scan-stage-msg');
    stage.append(mirror, count, stageMsg);

    const side = el('div', 'scan-side');
    const head = el('div', 'scan-head');
    const title = el('h2', 'scan-title', COPY.title);
    title.id = `scan-title-${uid}`;
    const closeBtn = el('button', 'scan-close');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', COPY.close);
    closeBtn.innerHTML = xIcon.replace('<svg ', '<svg aria-hidden="true" focusable="false" class="scan-icon" ');
    head.append(title, closeBtn);
    const privacy = el('p', 'scan-privacy', COPY.privacy);
    privacy.id = `scan-privacy-${uid}`;
    const status = el('p', 'scan-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const readout = el('dl', 'scan-readout');
    readout.hidden = true;
    const note = el('p', 'scan-note');
    note.hidden = true;
    const nextStep = el('p', 'scan-next', COPY.nextStep);
    nextStep.hidden = true;
    const actions = el('div', 'scan-actions');
    const credit = el('p', 'scan-credit', COPY.sampleCredit);
    credit.hidden = true;
    side.append(head, privacy, status, readout, nextStep, note, actions, credit);

    panel.append(stage, side);
    root.append(panel);
    host.append(root);

    const colours = () => ({
      line: cssVar(root, '--scan-drape', '#3F8F78'),
      jaw: cssVar(root, '--scan-drape', '#3F8F78'),
      chin: cssVar(root, '--scan-marker', '#F0714F'),
    });

    // ---------- state ----------
    let stream: MediaStream | null = null;
    let landmarker: FaceLandmarker | null = null;
    let holdsLandmarker = false;
    let raf = 0;
    let timers: number[] = [];
    let lastVideoTime = -1;
    let lastTs = 0;
    let frameNo = 0;
    let zEma: Float32Array | null = null;
    let liveHint: Hint = 'searching';
    let lightHint: Lighting = 'ok';
    let pending: FaceMesh | null = null; // captured, not yet accepted
    let counting = false;
    let closed = false;
    let fromSample = false;

    const setStatus = (text: string) => { if (status.textContent !== text) status.textContent = text; };
    const setActions = (...btns: HTMLButtonElement[]) => { actions.replaceChildren(...btns); };
    const setState = (s: 'loading' | 'live' | 'counting' | 'review' | 'error') => { stage.dataset.state = s; };

    function clearTimers() { timers.forEach(clearTimeout); timers = []; }

    function stopCamera() {
      cancelAnimationFrame(raf); raf = 0;
      if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
      video.pause();
      video.srcObject = null;
      zEma = null;
      overlay.getContext('2d')?.clearRect(0, 0, overlay.width, overlay.height);
    }

    function dropPending() {
      if (pending) { pending.texture.close(); pending = null; }
    }

    function finish(result: FaceMesh | null) {
      if (closed) return;
      closed = true;
      clearTimers();
      stopCamera();
      if (!result) dropPending();
      pending = null;
      if (holdsLandmarker) { holdsLandmarker = false; landmarker = null; release(); }
      // free the review canvas backing store
      still.width = still.height = 0; overlay.width = overlay.height = 0;
      document.removeEventListener('keydown', onKey, true);
      root.remove();
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
      resolve(result);
    }

    // ---------- focus trap + Esc ----------
    function focusables(): HTMLElement[] {
      return [...panel.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')]
        .filter((e) => !e.closest('[hidden]'));
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); return; }
      if (e.key !== 'Tab' || opts.inline) return;
      const f = focusables();
      if (!f.length) { e.preventDefault(); panel.focus(); return; }
      const first = f[0], last = f[f.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel || !panel.contains(active))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (active === last || !panel.contains(active))) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', onKey, true);
    closeBtn.addEventListener('click', () => finish(null));
    if (!opts.inline) root.addEventListener('mousedown', (e) => { if (e.target === root) finish(null); });

    // ---------- buttons ----------
    const captureBtn = button(COPY.capture, 'primary', cameraIcon);
    const sampleBtn = button(COPY.sample, 'quiet');
    const retryBtn = button(COPY.retry, 'quiet', retryIcon);
    const useBtn = button(COPY.use, 'primary', checkIcon);
    const tryAgainBtn = button(COPY.tryAgain, 'quiet', retryIcon);
    captureBtn.addEventListener('click', () => (counting ? cancelCountdown() : startCountdown()));
    sampleBtn.addEventListener('click', () => void runSample());
    retryBtn.addEventListener('click', () => { dropPending(); void startCamera(); });
    tryAgainBtn.addEventListener('click', () => { dropPending(); void startCamera(); });
    useBtn.addEventListener('click', () => { const m = pending; pending = null; finish(m); });

    function moveFocusInto(btn: HTMLElement) {
      // keep keyboard users inside the panel when the button they used disappears
      if (!panel.contains(document.activeElement) || document.activeElement === document.body) btn.focus({ preventScroll: true });
    }

    // ---------- error ----------
    function showError(kind: ErrorKind) {
      clearTimers();
      counting = false;
      stopCamera();
      setState('error');
      stage.dataset.error = kind;
      stageMsg.textContent = '';
      readout.hidden = true; nextStep.hidden = true; note.hidden = true; credit.hidden = true;
      still.hidden = true;
      setStatus(COPY.errors[kind]);
      const canRetry = kind !== 'insecure' && kind !== 'no-camera';
      // the sample needs the same model, so it is no way out of a model failure
      setActions(...(canRetry ? [tryAgainBtn] : []), ...(kind === 'model' ? [] : [sampleBtn]));
      moveFocusInto(canRetry ? tryAgainBtn : sampleBtn);
    }

    async function ensureLandmarker(): Promise<FaceLandmarker | null> {
      if (landmarker) return landmarker;
      holdsLandmarker = true;
      try { landmarker = await acquire(); return landmarker; }
      catch { holdsLandmarker = false; release(); return null; }
    }

    // ---------- camera ----------
    async function startCamera() {
      clearTimers();
      fromSample = false;
      delete stage.dataset.error;
      still.hidden = true; readout.hidden = true; nextStep.hidden = true; note.hidden = true; credit.hidden = true;
      setState('loading');
      setActions(sampleBtn);
      if (!window.isSecureContext) return showError('insecure');
      if (!navigator.mediaDevices?.getUserMedia) return showError('no-camera');

      setStatus(COPY.loading);
      stageMsg.textContent = COPY.loading;
      // camera and model in parallel; the permission prompt shows while the model loads
      const cam = navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
      }).then((s) => ({ s }), (err: DOMException) => ({ err }));
      const lmP = ensureLandmarker();
      const camRes = await cam;
      if (closed) { if ('s' in camRes) camRes.s.getTracks().forEach((t) => t.stop()); return; }
      if ('err' in camRes) {
        const n = camRes.err?.name;
        return showError(n === 'NotAllowedError' || n === 'SecurityError' ? 'denied'
          : n === 'NotFoundError' || n === 'OverconstrainedError' || n === 'DevicesNotFoundError' ? 'no-camera'
          : n === 'NotReadableError' || n === 'AbortError' || n === 'TrackStartError' ? 'busy' : 'no-camera');
      }
      stream = camRes.s;
      const l = await lmP;
      if (closed) return;
      if (!l) return showError('model');
      video.srcObject = stream;
      stageMsg.textContent = COPY.starting;
      try { await video.play(); } catch { /* autoplay with muted should not fail; frames still arrive */ }
      await new Promise<void>((r) => (video.readyState >= 2 ? r() : video.addEventListener('loadeddata', () => r(), { once: true })));
      if (closed || !stream) return;
      const W = video.videoWidth, H = video.videoHeight;
      stage.style.setProperty('--scan-aspect', `${W} / ${H}`);
      overlay.width = W; overlay.height = H;
      stageMsg.textContent = '';
      setState('live');
      setActions(captureBtn, sampleBtn);
      captureBtn.querySelector('span')!.textContent = COPY.capture;
      moveFocusInto(captureBtn);
      lastVideoTime = -1;
      loop();
    }

    function loop() {
      raf = requestAnimationFrame(loop);
      if (!landmarker || video.readyState < 2 || video.currentTime === lastVideoTime) return;
      lastVideoTime = video.currentTime;
      const ts = Math.max(performance.now(), lastTs + 1);
      lastTs = ts;
      void detectVideo(landmarker, video, ts).then((res) => {
        if (closed || !stream) return;
        const W = video.videoWidth, H = video.videoHeight;
        const g = overlay.getContext('2d')!;
        g.clearRect(0, 0, W, H);
        const faces = distinctFaces(res.faceLandmarks);
        frameNo++;
        if (faces.length === 0) { liveHint = 'searching'; zEma = null; }
        else if (faces.length > 1) { liveHint = 'multiple'; zEma = null; }
        else {
          const lm = faces[0];
          drawLandmarks(g, lm, W, H, colours(), Math.max(1, W / 640));
          liveHint = hintFor(lm, W, H);
          // temporal smoothing of the noisy relative depth
          if (!zEma) { zEma = new Float32Array(468); for (let i = 0; i < 468; i++) zEma[i] = lm[i].z; }
          else for (let i = 0; i < 468; i++) zEma[i] += Z_EMA * (lm[i].z - zEma[i]);
          if (frameNo % 15 === 1) {
            let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
            for (let i = 0; i < 468; i++) { const p = lm[i]; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
            const size = Math.max((x1 - x0) * W, (y1 - y0) * H);
            lightHint = lightingOf(video, x0 * W, y0 * H, size);
          }
        }
        const hint: Hint = liveHint === 'ready' && lightHint !== 'ok' ? lightHint : liveHint;
        guide.dataset.ok = String(hint === 'ready');
        if (!counting) setStatus(COPY.hints[hint]);
      }).catch(() => { /* a dropped frame is not worth surfacing */ });
    }

    // ---------- countdown + capture ----------
    function startCountdown() {
      counting = true;
      setState('counting');
      captureBtn.querySelector('span')!.textContent = COPY.cancel;
      setStatus(COPY.counting);
      const animate = !reduceMotion();
      for (let k = 0; k < COUNTDOWN_S; k++) {
        timers.push(window.setTimeout(() => {
          count.textContent = String(COUNTDOWN_S - k);
          if (animate) { count.classList.remove('scan-count--tick'); void count.offsetWidth; count.classList.add('scan-count--tick'); }
        }, k * 1000));
      }
      timers.push(window.setTimeout(() => void capture(), COUNTDOWN_S * 1000));
    }

    function cancelCountdown() {
      clearTimers();
      counting = false;
      count.textContent = '';
      setState('live');
      captureBtn.querySelector('span')!.textContent = COPY.capture;
    }

    async function capture() {
      clearTimers();
      count.textContent = '';
      counting = false;
      if (!landmarker || !stream) return;
      const W = video.videoWidth, H = video.videoHeight;
      const frame = document.createElement('canvas');
      frame.width = W; frame.height = H;
      frame.getContext('2d')!.drawImage(video, 0, 0, W, H);
      const depth = zEma ? zEma.slice() : undefined;
      const ts = Math.max(performance.now(), lastTs + 1);
      lastTs = ts;
      let res;
      try { res = await detectVideo(landmarker, frame, ts); }
      catch { return showError('model'); }
      if (closed) return;
      const faces = distinctFaces(res.faceLandmarks);
      if (faces.length === 0) return showError('no-face');
      if (faces.length > 1) return showError('multiple-faces');
      const lm = faces[0];
      const built = await meshFromFrame(frame, W, H, lm, depth);
      stopCamera();
      if (closed) { built.mesh.texture.close(); return; }
      showReview(frame, W, H, lm, built.mesh, built.lighting);
      frame.width = frame.height = 0;
    }

    // ---------- sample ----------
    async function runSample() {
      clearTimers();
      counting = false;
      stopCamera();
      dropPending();
      fromSample = true;
      delete stage.dataset.error;
      setState('loading');
      still.hidden = true; readout.hidden = true; nextStep.hidden = true; note.hidden = true;
      setStatus(COPY.loading);
      stageMsg.textContent = COPY.loading;
      setActions();
      const l = await ensureLandmarker();
      if (closed) return;
      if (!l) { fromSample = false; return showError('model'); }
      let bmp: ImageBitmap;
      try { bmp = await createImageBitmap(await (await fetch(sampleUrl)).blob()); }
      catch { return showError('model'); }
      if (closed) { bmp.close(); return; }
      const a = await analyseImage(bmp, l);
      if (closed) { if (a.ok) a.mesh.texture.close(); bmp.close(); return; }
      if (!a.ok) { bmp.close(); return showError(a.reason === 'model' ? 'model' : a.reason); }
      showReview(bmp, bmp.width, bmp.height, a.landmarks, a.mesh, a.lighting);
      bmp.close();
    }

    // ---------- review ----------
    function showReview(src: CanvasImageSource, W: number, H: number, lm: { x: number; y: number }[], mesh: FaceMesh, lighting: Lighting) {
      pending = mesh;
      still.width = W; still.height = H;
      const g = still.getContext('2d')!;
      g.drawImage(src, 0, 0, W, H);
      drawLandmarks(g, lm, W, H, colours(), Math.max(1, W / 640));
      still.hidden = false;
      still.setAttribute('aria-label', fromSample
        ? 'The sample face with the fitted face mesh drawn over it.'
        : 'Your captured frame with the fitted face mesh drawn over it.');
      stage.style.setProperty('--scan-aspect', `${W} / ${H}`);
      stage.dataset.sample = String(fromSample);
      setState('review');
      stageMsg.textContent = '';
      const mm = (m: number) => `${Math.round(m * 1000)} mm`;
      readout.replaceChildren(
        el('dt', '', 'Jaw width'), el('dd', '', mm(mesh.jawWidthM)),
        el('dt', '', 'Lower lip to chin'), el('dd', '', mm(mesh.chinHeightM)),
      );
      readout.hidden = false;
      note.textContent = [fromSample ? COPY.noteSample : COPY.note, COPY.lightingAfter[lighting]].filter(Boolean).join(' ');
      note.hidden = false;
      nextStep.hidden = false;
      credit.hidden = !fromSample;
      setStatus(fromSample ? COPY.mappedSample : COPY.mapped);
      setActions(useBtn, retryBtn);
      useBtn.focus({ preventScroll: true });
    }

    // ---------- go ----------
    title.textContent = COPY.title;
    panel.focus({ preventScroll: true });
    void startCamera();
  });
}
