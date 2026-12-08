// The hero studio: a 2D planning poster that works on its own, upgraded to the
// 3D model (src/hero3d) after first paint when WebGL is available. Every
// control drives both, so nothing depends on the 3D chunk arriving.
import { lateral, measureFromProjection, fadeDef, LIP_X, UNIT } from '../lib/profile';
import { clamp, hasWebGL, whenIdle } from '../lib/env';
import type { Hero, Measure } from '../hero3d';
import { mountSheet } from '../ui/sheet';

type State = { projection: number; cleft: boolean; skin: number; bone: number };
const DEFAULT: State = { projection: 0, cleft: false, skin: 60, bone: 100 };

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

const fmtMm = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} mm`;
const spokenMm = (v: number) =>
  v === 0 ? '0 millimetres, neutral'
    : `${Math.abs(v)} millimetres ${v > 0 ? 'forward' : 'back'}`;

export function initHero() {
  const stage = $('#stage');
  const poster = $<SVGSVGElement>('#poster');
  const canvasHost = $('#hero-canvas');
  const status = $('#stage-status');
  const projection = $<HTMLInputElement>('#projection');
  const projectionOut = $<HTMLOutputElement>('#projection-out');
  const skin = $<HTMLInputElement>('#skin');
  const skinOut = $<HTMLOutputElement>('#skin-out');
  const bone = $<HTMLInputElement>('#bone');
  const boneOut = $<HTMLOutputElement>('#bone-out');
  const cleft = $<HTMLButtonElement>('#cleft');
  const roPog = $('#ro-pog');
  const roLab = $('#ro-lab');
  const btnHandles = $<HTMLButtonElement>('#tool-handles');
  const btnUndo = $<HTMLButtonElement>('#tool-undo');
  const btnRedo = $<HTMLButtonElement>('#tool-redo');
  const btnReset = $<HTMLButtonElement>('#tool-reset');
  const btnSave = $<HTMLButtonElement>('#tool-save');
  const btnScan = $<HTMLButtonElement>('#scan-start');
  const btnClear = $<HTMLButtonElement>('#scan-clear');
  const privacy = $('#scan-privacy');
  const scanHost = $('#scan-host');

  let state: State = { ...DEFAULT };
  let hero: Hero | null = null;
  let live3d = false; // true once a real canvas is on screen
  let draggingSlider = false;
  const past: State[] = [];
  const future: State[] = [];

  /* ------------------------------------------------------------ poster */
  // The drawing faces left, toward the name, so the chin stays clear of the
  // panel. Geometry is drawn facing right and mirrored; labels are not.
  const X = (x: number) => 240 - x;
  poster.innerHTML = `
    ${fadeDef('poster-fade')}
    <g class="ruler"></g>
    <g transform="matrix(-1 0 0 1 240 0)">
      <path class="face" fill="url(#poster-fade)"/>
      <line class="lipline" x1="${LIP_X}" y1="128" x2="${LIP_X}" y2="262"/>
      <path class="contour"/>
      <line class="measure" y1="0" y2="0"/>
      <line class="measure end-a" y1="0" y2="0"/>
      <line class="measure end-b" y1="0" y2="0"/>
      <line class="cleft-mark" y1="0" y2="0"/>
      <circle class="pog-hit" r="11" fill="transparent"/>
      <circle class="pog" r="3.2"/>
    </g>
    <text class="label-coral measure-label" text-anchor="end"></text>
    <text class="lip-label" x="${X(LIP_X) + 4}" y="270">lip line</text>`;

  // Millimetre ruler along the bottom of the drawing, read from the lip line.
  const ruler = poster.querySelector('.ruler')!;
  let ticks = '';
  for (let mm = -22; mm <= 18; mm++) {
    const x = X(LIP_X) - mm * UNIT;
    const long = mm % 5 === 0;
    ticks += `<line class="tick" x1="${x}" y1="292" x2="${x}" y2="${long ? 283 : 288}"/>`;
  }
  ruler.innerHTML = ticks;

  const face = poster.querySelector('.face')!;
  const contour = poster.querySelector('.contour')!;
  const measure = poster.querySelectorAll<SVGLineElement>('.measure');
  const cleftMark = poster.querySelector<SVGLineElement>('.cleft-mark')!;
  const measureLabel = poster.querySelector<SVGTextElement>('.measure-label')!;
  const pog = poster.querySelector<SVGCircleElement>('.pog')!;
  const pogHit = poster.querySelector<SVGCircleElement>('.pog-hit')!;

  function drawPoster() {
    const g = lateral({ proj: state.projection });
    face.setAttribute('d', g.fill);
    contour.setAttribute('d', g.line);
    const y = g.pogonion.y;
    const [line, a, b] = measure;
    line.setAttribute('x1', String(LIP_X)); line.setAttribute('x2', String(g.pogonion.x));
    line.setAttribute('y1', String(y)); line.setAttribute('y2', String(y));
    for (const [el, x] of [[a, LIP_X], [b, g.pogonion.x]] as const) {
      el.setAttribute('x1', String(x)); el.setAttribute('x2', String(x));
      el.setAttribute('y1', String(y - 4)); el.setAttribute('y2', String(y + 4));
    }
    measureLabel.textContent = fmtMm(state.projection);
    measureLabel.setAttribute('x', String(X(Math.max(LIP_X, g.pogonion.x)) - 8));
    measureLabel.setAttribute('y', String(y + 2.5));
    pog.setAttribute('cx', String(g.pogonion.x)); pog.setAttribute('cy', String(y));
    pogHit.setAttribute('cx', String(g.pogonion.x)); pogHit.setAttribute('cy', String(y));
    // A chin cleft is a front-view feature; in profile it is marked on the chin.
    cleftMark.setAttribute('x1', String(g.pogonion.x + 7)); cleftMark.setAttribute('x2', String(g.pogonion.x + 7));
    cleftMark.setAttribute('y1', String(y - 7)); cleftMark.setAttribute('y2', String(y + 7));
    cleftMark.classList.toggle('is-on', state.cleft);
  }

  /* ---------------------------------------------------------- controls */
  function fill(input: HTMLInputElement, from: number, to: number) {
    const span = Number(input.max) - Number(input.min);
    const pct = (v: number) => ((v - Number(input.min)) / span) * 100;
    const a = pct(Math.min(from, to));
    const b = pct(Math.max(from, to));
    input.style.setProperty('--fill-from', `${a}%`);
    input.style.setProperty('--fill-to', `${b}%`);
  }

  function showMeasure(m: Measure) {
    roPog.textContent = m.pogonionMm.toFixed(1);
    roLab.textContent = m.labiomentalDeg.toFixed(1);
  }

  function render() {
    projection.value = String(state.projection);
    projectionOut.value = fmtMm(state.projection);
    projectionOut.classList.toggle('is-moved', state.projection !== 0);
    projection.classList.toggle('is-plan', state.projection !== 0);
    projection.setAttribute('aria-valuetext', spokenMm(state.projection));
    fill(projection, 0, state.projection);

    skin.value = String(state.skin);
    skinOut.value = `${state.skin}%`;
    skin.setAttribute('aria-valuetext', `${state.skin} percent opacity`);
    fill(skin, 0, state.skin);

    bone.value = String(state.bone);
    boneOut.value = `${state.bone}%`;
    bone.setAttribute('aria-valuetext', `${state.bone} percent opacity`);
    fill(bone, 0, state.bone);

    cleft.setAttribute('aria-checked', String(state.cleft));
    drawPoster();
    if (!live3d) showMeasure(measureFromProjection(state.projection));

    if (!live3d) {
      btnUndo.disabled = past.length === 0;
      btnRedo.disabled = future.length === 0;
    }
  }

  function push3d(prev: State | null) {
    if (!hero) return;
    if (!prev || prev.projection !== state.projection) hero.setProjection(state.projection);
    if (!prev || prev.cleft !== state.cleft) hero.setCleft(state.cleft);
    if (!prev || prev.skin !== state.skin) hero.setSkin(state.skin / 100);
    if (!prev || prev.bone !== state.bone) hero.setBone(state.bone / 100);
  }

  /** Apply a change. `commit` records it for undo (on release, not per frame). */
  function set(next: Partial<State>, commit: boolean) {
    const prev = state;
    state = { ...state, ...next };
    if (commit && !live3d) {
      past.push(prev);
      if (past.length > 100) past.shift();
      future.length = 0;
    }
    push3d(prev);
    render();
  }

  // Projection commits on change (release or key step), previews on input.
  let committed = state;
  projection.addEventListener('pointerdown', () => { draggingSlider = true; committed = state; });
  projection.addEventListener('input', () => {
    const prev = state;
    state = { ...state, projection: Number(projection.value) };
    push3d(prev);
    render();
  });
  projection.addEventListener('change', () => {
    draggingSlider = false;
    if (!live3d && committed.projection !== state.projection) {
      past.push(committed); future.length = 0;
    }
    committed = state;
    render();
  });
  projection.addEventListener('focus', () => { committed = state; });

  skin.addEventListener('input', () => set({ skin: Number(skin.value) }, false));
  bone.addEventListener('input', () => set({ bone: Number(bone.value) }, false));
  cleft.addEventListener('click', () => set({ cleft: !state.cleft }, true));

  btnHandles.addEventListener('click', () => {
    const on = btnHandles.getAttribute('aria-pressed') !== 'true';
    btnHandles.setAttribute('aria-pressed', String(on));
    stage.classList.toggle('handles-off', !on);
    pog.style.visibility = on ? '' : 'hidden';
    hero?.setHandlesVisible(on);
  });

  function undo() {
    if (live3d) { hero!.undo(); return; }
    const prev = past.pop();
    if (!prev) return;
    future.push(state);
    state = prev; committed = state;
    push3d(null); render();
  }
  function redo() {
    if (live3d) { hero!.redo(); return; }
    const next = future.pop();
    if (!next) return;
    past.push(state);
    state = next; committed = state;
    push3d(null); render();
  }
  function reset() {
    if (live3d) hero!.reset();
    else if (JSON.stringify(state) !== JSON.stringify(DEFAULT)) { past.push(state); future.length = 0; }
    state = { ...DEFAULT }; committed = state;
    if (!live3d) push3d(null);
    render();
  }
  btnUndo.addEventListener('click', undo);
  btnRedo.addEventListener('click', redo);
  btnReset.addEventListener('click', reset);

  stage.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
    if ((e.target as HTMLElement).matches('input[type="text"], textarea')) return;
    e.preventDefault();
    if (e.shiftKey) redo(); else undo();
  });

  /* -------------------------------------- direct manipulation on poster */
  // The pogonion is a handle: drag it forward or back, 1:1, from where it was
  // grabbed. The slider mirrors it for keyboard and screen-reader users.
  let pogDrag: { startX: number; startMm: number; k: number } | null = null;
  pogHit.addEventListener('pointerdown', (e) => {
    if (live3d || btnHandles.getAttribute('aria-pressed') !== 'true') return;
    const ctm = poster.getScreenCTM();
    if (!ctm) return;
    pogHit.setPointerCapture(e.pointerId);
    committed = state;
    pogDrag = { startX: e.clientX, startMm: state.projection, k: 1 / (ctm.a * UNIT) };
    stage.classList.add('is-grabbing');
    e.preventDefault();
  });
  pogHit.addEventListener('pointermove', (e) => {
    if (!pogDrag) return;
    const mm = pogDrag.startMm - (e.clientX - pogDrag.startX) * pogDrag.k; // mirrored: left is forward
    const snapped = clamp(Math.round(mm * 2) / 2, -6, 10);
    if (snapped !== state.projection) set({ projection: snapped }, false);
  });
  const endPog = () => {
    if (!pogDrag) return;
    pogDrag = null;
    stage.classList.remove('is-grabbing');
    if (committed.projection !== state.projection) { past.push(committed); future.length = 0; }
    committed = state;
    render();
  };
  pogHit.addEventListener('pointerup', endPog);
  pogHit.addEventListener('pointercancel', endPog);

  /* ------------------------------------------------------- save profile */
  btnSave.addEventListener('click', async () => {
    btnSave.disabled = true;
    try {
      let blob: Blob | null = null;
      if (live3d && hero) {
        blob = await hero.snapshot();
        if (!blob.size) blob = null;
      }
      blob ??= await posterPng();
      download(blob, 'chin-profile.png');
      announce('Saved chin-profile.png.');
    } catch {
      announce('The profile could not be saved.');
    } finally {
      btnSave.disabled = false;
    }
  });

  async function posterPng(): Promise<Blob> {
    // Inline computed colours, since an SVG drawn into a canvas has no CSS.
    const clone = poster.cloneNode(true) as SVGSVGElement;
    const src = poster.querySelectorAll('*');
    clone.querySelectorAll('*').forEach((el, i) => {
      const cs = getComputedStyle(src[i]);
      for (const p of ['stop-color', 'stop-opacity', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'visibility', 'font-family', 'font-size'])
        (el as SVGElement).style.setProperty(p, cs.getPropertyValue(p));
      if (el.classList.contains('cleft-mark') && !state.cleft) (el as SVGElement).style.opacity = '0';
    });
    clone.setAttribute('width', '1200');
    clone.setAttribute('height', '1500');
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = 1200; c.height = 1500;
      const ctx = c.getContext('2d')!;
      const css = getComputedStyle(document.documentElement);
      ctx.fillStyle = css.getPropertyValue('--surface').trim();
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, 1200, 1500);
      ctx.fillStyle = css.getPropertyValue('--text').trim();
      ctx.font = '500 30px "Geist Mono", monospace';
      const m = measureFromProjection(state.projection);
      ctx.fillText(`Pogonion ${m.pogonionMm.toFixed(1)} mm   Labiomental ${m.labiomentalDeg.toFixed(1)}°`, 64, 128);
      ctx.fillText(`Projection ${fmtMm(state.projection)}${state.cleft ? '   Chin cleft' : ''}`, 64, 80);
      return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob'))), 'image/png'));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function download(blob: Blob, name: string) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  let statusTimer = 0;
  function announce(msg: string, sticky = false) {
    clearTimeout(statusTimer);
    status.textContent = msg;
    if (!sticky) statusTimer = window.setTimeout(() => { status.textContent = ''; }, 5000);
  }

  /* ------------------------------------------------------------- 3D */
  let resolveHero!: (h: Hero | null) => void;
  const heroReady = new Promise<Hero | null>((r) => { resolveHero = r; });

  const webgl = hasWebGL();
  if (!webgl) {
    stage.dataset.state = 'fallback';
    btnScan.hidden = true;
    privacy.hidden = true;
    announce('3D is off in this browser, so this is the planning drawing. It works the same way.', true);
    resolveHero(null);
  } else {
    whenIdle(async () => {
      try {
        const mod = await import('../hero3d');
        hero = mod.mountHero(canvasHost);
        push3d(null);
        hero.setHandlesVisible(btnHandles.getAttribute('aria-pressed') === 'true');
        hero.onMeasure((m) => {
          if (!live3d) return;
          showMeasure(m);
          // Mirror handle drags back into the slider. Assumes the model's
          // neutral pogonion is 38 mm, as in the hero3d contract stub.
          if (draggingSlider) return;
          const mm = clamp(Math.round((m.pogonionMm - 38) * 2) / 2, -6, 10);
          if (mm !== state.projection) { state = { ...state, projection: mm }; committed = state; render(); }
        });
        if (canvasHost.dataset.stub === 'true') {
          // Contract stub: no canvas. Keep the poster as the working view.
          resolveHero(hero);
          return;
        }
        stage.dataset.state = 'loading';
        announce('Loading the 3D model.', true);
        await waitForCanvas(canvasHost);
        live3d = true;
        stage.dataset.state = 'ready';
        btnUndo.disabled = false;
        btnRedo.disabled = false;
        announce('');
        resolveHero(hero);
      } catch (err) {
        stage.dataset.state = 'fallback';
        announce('The 3D model did not load, so this is the planning drawing. It works the same way.', true);
        resolveHero(null);
        console.warn(err);
      }
    });
  }

  /* ------------------------------------------------------------ scan */
  btnScan.addEventListener('click', async () => {
    btnScan.disabled = true;
    try {
      const h = await heroReady;
      if (!h) { announce('Scanning needs the 3D model, which is not available here.'); return; }
      scanHost.hidden = false;
      const { startScan } = await import('../scan');
      const mesh = await startScan(scanHost);
      if (mesh) {
        h.loadFace(mesh);
        btnClear.hidden = false;
        announce('Face mapped from one camera frame. An estimate, not a medical scan.');
      }
    } catch {
      announce('The scan could not start. The planning tools still work without it.');
    } finally {
      scanHost.hidden = true;
      scanHost.replaceChildren();
      btnScan.disabled = false;
      if (!btnClear.hidden) btnClear.focus(); else btnScan.focus();
    }
  });
  btnClear.addEventListener('click', () => {
    hero?.clearFace();
    btnClear.hidden = true;
    btnScan.focus();
    announce('Scan cleared.');
  });

  mountSheet($('#panel'), $('#sheet-grip'), $('#panel-more'));
  render();
}

function waitForCanvas(host: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    if (host.querySelector('canvas')) return resolve();
    const mo = new MutationObserver(() => {
      if (host.querySelector('canvas')) { mo.disconnect(); resolve(); }
    });
    mo.observe(host, { childList: true, subtree: true });
  });
}
