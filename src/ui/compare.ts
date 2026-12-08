// Before/after compare. Direct manipulation: the divider (the bone) tracks the
// pointer 1:1 and respects where it was grabbed; the revealed layer (the skin)
// follows a beat behind on a critically damped spring. Keyboard steps and
// clicks on the frame spring the divider too, from wherever it currently is.
import { lateral, frontal, fadeDef, LIP_X, type LateralParams, type FrontalParams } from '../lib/profile';
import { spring } from '../lib/spring';
import { clamp, reducedMotion } from '../lib/env';
import { icon } from './icons';
import type { WorkPair } from '../lib/work';

function lateralSvg(p: LateralParams, ref: LateralParams | null, cut: boolean, planned: boolean) {
  const g = lateral(p);
  const lipX = LIP_X + (p.lip ?? 0) * 2;
  const id = `fade-${Math.random().toString(36).slice(2, 8)}`;
  let ghost = '';
  if (ref) ghost = `<path class="ghost" d="${lateral(ref).line}"/>`;
  const cutLine = cut
    ? `<line class="cut" x1="120" y1="${g.fold.y + 12}" x2="${g.pogonion.x + 14}" y2="${g.fold.y + 6}"/>`
    : '';
  // Framed so the lip and chin sit on the frame's centre line, under the divider.
  return `<svg viewBox="66 0 240 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    ${fadeDef(id)}
    <g class="${planned ? 'planned' : 'reference'}">
      <path class="face" fill="url(#${id})" d="${g.fill}"/>
      <line class="lipline" x1="${lipX}" y1="128" x2="${lipX}" y2="262"/>
      ${ghost}${cutLine}
      <path class="contour" d="${g.line}"/>
      <circle class="pog" cx="${g.pogonion.x}" cy="${g.pogonion.y}" r="3"/>
    </g>
  </svg>`;
}

function frontalSvg(p: FrontalParams, cleft: boolean, planned: boolean) {
  const f = frontal(p);
  return `<svg viewBox="0 0 240 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <g class="${planned ? 'planned' : 'reference'}">
      <path class="face" d="${f.jaw} Z"/>
      <line class="lipline" x1="120" y1="60" x2="120" y2="280"/>
      <path class="contour" d="${f.jaw}"/>
      <path class="lip" d="${f.mouth}"/>
      <path class="lip" d="${f.lip}"/>
      ${cleft ? `<path class="cleft-line" d="${f.cleft}"/>` : ''}
    </g>
  </svg>`;
}

function picture(slug: string, side: 'before' | 'after', alt: string) {
  const base = `${import.meta.env.BASE_URL}work/${slug}-${side}`;
  return `<picture>
    <source type="image/avif" srcset="${base}.avif" />
    <source type="image/webp" srcset="${base}.webp" />
    <img src="${base}.webp" alt="${alt}" width="1600" height="2000" loading="lazy" decoding="async" />
  </picture>`;
}

export function mountCompare(fig: HTMLElement, pair: WorkPair) {
  const d = pair.draw;
  let before: string;
  let after: string;
  if (pair.rendered) {
    before = picture(pair.slug, 'before', pair.alt.before);
    after = picture(pair.slug, 'after', pair.alt.after);
  } else if (d.view === 'lateral') {
    before = lateralSvg(d.before, null, false, false);
    after = lateralSvg(d.after, d.before, !!d.cut, true);
  } else {
    before = frontalSvg(d.before, false, false);
    after = frontalSvg(d.after, !!d.cleft, true);
  }

  fig.innerHTML = `
    <div class="cmp-layer">${before}</div>
    <div class="cmp-clip"><div class="cmp-inner">${after}</div></div>
    <span class="cmp-label ref" aria-hidden="true">Before</span>
    <span class="cmp-label plan" aria-hidden="true">After</span>
    <div class="cmp-handle">
      <div class="cmp-thumb" role="slider" tabindex="0"
        aria-label="Before and after divider"
        aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pair.start ?? 50}">${icon('arrows')}</div>
    </div>
    <figcaption class="cmp-sim">${pair.rendered ? 'Rendered from a synthetic model' : 'Drawn from a synthetic model'}</figcaption>`;

  if (!pair.rendered) {
    // The drawings carry their description here, since the SVGs are decorative.
    fig.setAttribute('aria-label', `${pair.alt.before} ${pair.alt.after}`);
    fig.setAttribute('role', 'group');
  }

  const thumb = fig.querySelector<HTMLElement>('.cmp-thumb')!;
  const handle = fig.querySelector<HTMLElement>('.cmp-handle')!;
  const clip = fig.querySelector<HTMLElement>('.cmp-clip')!;
  const inner = fig.querySelector<HTMLElement>('.cmp-inner')!;

  const start = pair.start ?? 50;
  let pos = start; // bone: where the divider is
  const setHandle = (v: number) => { handle.style.setProperty('--p', `${v}%`); };
  const setSkin = (v: number) => {
    clip.style.setProperty('--p', `${v}%`);
    inner.style.setProperty('--p', `${v}%`);
  };
  const skin = spring(start, setSkin, { damping: 1, response: reducedMotion.matches ? 0.001 : 0.16 });
  const bone = spring(start, (v) => { pos = v; setHandle(v); skin.set(v); aria(v); }, { damping: 1, response: 0.32 });

  const aria = (v: number) => {
    const r = Math.round(v);
    thumb.setAttribute('aria-valuenow', String(r));
    thumb.setAttribute('aria-valuetext', `${r} percent, before on the left, after on the right`);
  };

  const toPct = (clientX: number) => {
    const r = fig.getBoundingClientRect();
    return clamp(((clientX - r.left) / r.width) * 100, 0, 100);
  };

  let dragging = false;
  let grabOffset = 0;

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const onThumb = thumb.contains(e.target as Node);
    // Touch on the frame itself is left to the page so vertical scrolling works;
    // touch drags start from the thumb.
    if (e.pointerType === 'touch' && !onThumb) return;
    dragging = true;
    thumb.classList.add('is-grabbed');
    const p = toPct(e.clientX);
    grabOffset = onThumb ? pos - p : 0;
    (onThumb ? thumb : fig).setPointerCapture(e.pointerId);
    if (onThumb) bone.jump(pos);
    else bone.set(p);
    e.preventDefault();
  };
  const onMove = (e: PointerEvent) => {
    if (!dragging) return;
    bone.jump(clamp(toPct(e.clientX) + grabOffset, 0, 100));
  };
  const onUp = () => {
    if (!dragging) return;
    dragging = false;
    thumb.classList.remove('is-grabbed');
  };

  fig.addEventListener('pointerdown', onDown);
  fig.addEventListener('pointermove', onMove);
  fig.addEventListener('pointerup', onUp);
  fig.addEventListener('pointercancel', onUp);
  fig.addEventListener('lostpointercapture', onUp);

  thumb.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 20 : 5;
    let t: number | null = null;
    switch (e.key) {
      case 'ArrowLeft': case 'ArrowDown': t = pos - step; break;
      case 'ArrowRight': case 'ArrowUp': t = pos + step; break;
      case 'PageDown': t = pos - 20; break;
      case 'PageUp': t = pos + 20; break;
      case 'Home': t = 0; break;
      case 'End': t = 100; break;
    }
    if (t === null) return;
    e.preventDefault();
    const target = clamp(Math.round(t), 0, 100);
    if (reducedMotion.matches) bone.jump(target);
    else bone.set(target);
  });

  aria(start);
  setHandle(start);
  setSkin(start);
}

