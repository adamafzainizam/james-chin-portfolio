// The hero studio: a 2D planning poster that works on its own, upgraded to the
// 3D model (src/hero3d) after first paint when WebGL is available. Every
// control drives both, so nothing depends on the 3D chunk arriving.
import { lateral, measureFromProjection, fadeDef, LIP_X, UNIT } from '../lib/profile';
import { clamp, hasWebGL, isSoftwareGL, whenIdle } from '../lib/env';
import type { Axis, Hero, Measure, PlanState, Selection } from '../hero3d';
import { RANGE } from '../hero3d/history';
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
  const roHeight = $('#ro-height');
  const roShift = $('#ro-shift');
  const roBig = $('#ro-big');
  const btnHandles = $<HTMLButtonElement>('#tool-handles');
  const btnUndo = $<HTMLButtonElement>('#tool-undo');
  const btnRedo = $<HTMLButtonElement>('#tool-redo');
  const btnReset = $<HTMLButtonElement>('#tool-reset');
  const btnSave = $<HTMLButtonElement>('#tool-save');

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

  const bigonial0 = parseFloat(roBig.textContent ?? '');
  function showMeasure(m: Measure) {
    roPog.textContent = m.pogonionMm.toFixed(1);
    roLab.textContent = m.labiomentalDeg.toFixed(1);
    const h = m.heightMm ?? 0, s = m.shiftMm ?? 0, b = m.bigonialMm ?? bigonial0;
    roHeight.textContent = `${h > 0 ? '+' : h < 0 ? '−' : ''}${Math.abs(h).toFixed(1)} mm`;
    // Shift is read on the patient: L is his left.
    roShift.textContent = `${Math.abs(s).toFixed(1)} mm${s > 0 ? ' L' : s < 0 ? ' R' : ''}`;
    roBig.textContent = `${b.toFixed(1)} mm`;
    roHeight.classList.toggle('is-moved', h !== 0);
    roShift.classList.toggle('is-moved', s !== 0);
    roBig.classList.toggle('is-moved', Math.abs(b - bigonial0) > 0.05);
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
    if (e.key === 'Escape' && selected && !e.defaultPrevented) { hero?.select(null); return; }
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
    if ((e.target as HTMLElement).matches('input[type="text"], textarea')) return;
    e.preventDefault();
    if (e.shiftKey) redo(); else undo();
  });

  /* ------------------------------------------- handle selection, sliders */
  // Selecting a handle (its ring in 3D, Enter on it, or the segmented control) puts a slider in the
  // panel for each of its axes. Sliders and the 3D view drive the same plan, both ways.
  type AxisDef = { axis: Axis; label: string; pos: string; neg: string };
  const AXIS_SETS: Record<Exclude<Selection, null>, AxisDef[]> = {
    pogonion: [
      { axis: 'height', label: 'Height', pos: 'longer', neg: 'shorter' },
      { axis: 'shift', label: 'Shift', pos: 'to his left', neg: 'to his right' },
    ],
    gonion: [
      { axis: 'gx', label: 'Width', pos: 'out', neg: 'in' },
      { axis: 'gy', label: 'Up, down', pos: 'up', neg: 'down' },
      { axis: 'gz', label: 'Forward, back', pos: 'forward', neg: 'back' },
    ],
    cleft: [{ axis: 'cleft', label: 'Depth', pos: 'deep', neg: '' }],
  };
  const pick = $('#handle-pick');
  const axisGroup = $('#axis-group');
  const plan3d: Record<Axis, number> = { projection: 0, height: 0, shift: 0, gx: 0, gy: 0, gz: 0, cleft: 0 };
  let selected: Selection = null;
  let sliderActive: HTMLInputElement | null = null;
  const sliders = new Map<Axis, { input: HTMLInputElement; out: HTMLOutputElement; def: AxisDef }>();

  const spokenAxis = (d: AxisDef, v: number) => (v === 0 ? '0 millimetres, neutral'
    : `${Math.abs(v)} ${Math.abs(v) === 1 ? 'millimetre' : 'millimetres'} ${v > 0 ? d.pos : d.neg}`.trim());
  const fmtAxis = (d: AxisDef, v: number) => (d.axis === 'cleft' ? `${v.toFixed(1)} mm` : fmtMm(v));

  function paintSlider(axis: Axis) {
    const sl = sliders.get(axis);
    if (!sl) return;
    const v = plan3d[axis];
    if (sl.input !== sliderActive) sl.input.value = String(v);
    sl.out.value = fmtAxis(sl.def, v);
    sl.out.classList.toggle('is-moved', v !== 0);
    sl.input.setAttribute('aria-valuetext', spokenAxis(sl.def, v));
    fill(sl.input, 0, v);
  }

  function showSelection(sel: Selection) {
    selected = sel;
    pick.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      const on = (b.dataset.sel || null) === sel;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    sliders.clear();
    axisGroup.replaceChildren();
    axisGroup.hidden = !sel;
    if (!sel) return;
    axisGroup.setAttribute('aria-label', `${pick.querySelector(`[data-sel="${sel}"]`)!.textContent} sliders`);
    for (const def of AXIS_SETS[sel]) {
      const [min, max] = RANGE[def.axis];
      const row = document.createElement('div');
      row.className = 'axis-row';
      const id = `ax-${def.axis}`;
      row.innerHTML = `<label for="${id}">${def.label}</label>
        <div class="axis-track" style="--zero: ${((-min) / (max - min)) * 100}%">
          <input type="range" id="${id}" min="${min}" max="${max}" step="0.25" value="0" title="Double-click to return to zero" />
        </div>
        <output for="${id}"></output>`;
      const input = row.querySelector('input')!;
      const out = row.querySelector('output')!;
      sliders.set(def.axis, { input, out, def });
      const send = (commit: boolean) => {
        // Pointer drags snap to the half millimetre, like the handles; the keys below step finer.
        const v = sliderActive ? Math.round(Number(input.value) * 2) / 2 : Number(input.value);
        plan3d[def.axis] = v;
        hero?.setAxis(def.axis, v, commit);
        paintSlider(def.axis);
      };
      input.addEventListener('pointerdown', () => { sliderActive = input; });
      input.addEventListener('input', () => send(false));
      input.addEventListener('change', () => { send(true); sliderActive = null; paintSlider(def.axis); });
      input.addEventListener('dblclick', () => { input.value = '0'; sliderActive = null; send(true); });
      input.addEventListener('keydown', (e) => {
        const step = e.shiftKey ? 0.25 : 0.5;
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
        if (e.key === 'Escape') { e.preventDefault(); hero?.select(null); pick.querySelector<HTMLButtonElement>('[data-sel=""]')!.focus(); return; }
        if (!dir) return;
        e.preventDefault();
        input.value = String(Math.min(max, Math.max(min, Math.round((Number(input.value) + dir * step) / 0.25) * 0.25)));
        send(true);
      });
      axisGroup.append(row);
      paintSlider(def.axis);
    }
  }

  pick.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-sel]');
    if (b) hero?.select((b.dataset.sel || null) as Selection);
  });
  pick.addEventListener('keydown', (e) => {
    const btns = [...pick.querySelectorAll<HTMLButtonElement>('button')];
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d || i < 0) return;
    e.preventDefault();
    const next = btns[(i + d + btns.length) % btns.length];
    next.focus();
    hero?.select((next.dataset.sel || null) as Selection);
  });

  function onPlan(s: PlanState) {
    Object.assign(plan3d, {
      projection: s.projectionMm, height: s.heightMm, shift: s.shiftMm, cleft: s.cleftMm, gx: s.gonion.x, gy: s.gonion.y, gz: s.gonion.z,
    });
    for (const axis of sliders.keys()) paintSlider(axis);
    if (state.cleft !== s.cleft) { state = { ...state, cleft: s.cleft }; render(); }
  }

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
    const snapped = clamp(Math.round(mm * 2) / 2, -12, 16);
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
  const webgl = hasWebGL();
  if (!webgl) {
    stage.dataset.state = 'fallback';
    announce('3D is off in this browser, so this is the planning drawing. It works the same way.', true);
  } else {
    const mount3d = async () => {
      try {
        const mod = await import('../hero3d');
        hero = mod.mountHero(canvasHost);
        push3d(null);
        hero.setHandlesVisible(btnHandles.getAttribute('aria-pressed') === 'true');
        hero.onState(onPlan);
        hero.onSelect(showSelection);
        hero.onMeasure((m) => {
          if (!live3d) return;
          showMeasure(m);
          // Mirror handle drags back into the slider. Assumes the model's
          // neutral pogonion is 38 mm, as in the hero3d contract stub.
          if (draggingSlider) return;
          const mm = clamp(Math.round((m.pogonionMm - 38) * 2) / 2, -12, 16);
          if (mm !== state.projection) { state = { ...state, projection: mm }; committed = state; render(); }
        });
        if (canvasHost.dataset.stub === 'true') {
          // Contract stub: no canvas. Keep the poster as the working view.
          return;
        }
        stage.dataset.state = 'loading';
        announce('Loading the 3D model.', true);
        await waitForCanvas(canvasHost);
        live3d = true;
        stage.dataset.state = 'ready';
        btnUndo.disabled = false;
        btnRedo.disabled = false;
        pick.hidden = false;
        announce('');
      } catch (err) {
        stage.dataset.state = 'fallback';
        announce('The 3D model did not load, so this is the planning drawing. It works the same way.', true);
        console.warn(err);
      }
    };
    if (isSoftwareGL()) {
      // No GPU: drawing the model on the processor is slow, so start with the planning drawing and
      // let the visitor ask for the 3D view.
      const load = $<HTMLButtonElement>('#stage-load');
      stage.dataset.state = 'fallback';
      load.hidden = false;
      announce('3D is paused on this device to keep the page fast. The planning drawing works the same way.', true);
      load.addEventListener('click', () => {
        load.hidden = true;
        stage.dataset.state = 'loading';
        announce('Loading the 3D model.', true);
        void mount3d();
      }, { once: true });
    } else {
      whenIdle(() => { void mount3d(); });
    }
  }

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
