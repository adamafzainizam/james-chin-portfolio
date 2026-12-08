// Below 1024px the studio panel is a bottom sheet over the model. Collapsed, it
// shows the readout and the projection slider; open, everything. The grip
// tracks the finger 1:1 from where it was grabbed, rubber-bands past either
// end, and on release projects the flick (Apple's deceleration formula) to
// choose open or closed, then springs there carrying the release velocity.
import { spring } from '../lib/spring';
import { reducedMotion } from '../lib/env';

const mq = matchMedia('(max-width: 1023px)');

function project(v: number, rate = 0.998) {
  return ((v / 1000) * rate) / (1 - rate);
}
function rubberband(over: number, dim: number, c = 0.55) {
  return (over * dim * c) / (dim + c * Math.abs(over));
}

export function mountSheet(panel: HTMLElement, grip: HTMLButtonElement, more: HTMLElement) {
  let open = false;
  let closedY = 0;
  let y = 0;

  const apply = (v: number) => { y = v; panel.style.setProperty('--sheet-y', `${v}px`); };
  const s = spring(0, apply, { damping: 1, response: 0.34 });

  const measure = () => {
    // Collapse so the top of the extra controls sits just below the stage edge.
    closedY = Math.max(0, panel.offsetHeight - more.offsetTop + 4);
  };

  const setOpen = (o: boolean, velocity = 0) => {
    open = o;
    grip.setAttribute('aria-expanded', String(o));
    more.inert = !o;
    const target = o ? 0 : closedY;
    if (reducedMotion.matches) s.jump(target);
    else s.set(target, { velocity });
  };

  const enable = () => {
    if (mq.matches) {
      measure();
      open = false;
      grip.setAttribute('aria-expanded', 'false');
      more.inert = true;
      s.jump(closedY);
    } else {
      more.inert = false;
      grip.setAttribute('aria-expanded', 'true');
      s.jump(0);
    }
  };
  enable();
  mq.addEventListener('change', enable);
  new ResizeObserver(() => {
    if (!mq.matches) return;
    measure();
    if (!open) s.jump(closedY);
  }).observe(panel);

  let drag: { startY: number; startSheet: number; hist: { y: number; t: number }[]; moved: boolean } | null = null;

  grip.addEventListener('pointerdown', (e) => {
    if (!mq.matches || e.button !== 0) return;
    grip.setPointerCapture(e.pointerId);
    s.stop();
    drag = { startY: e.clientY, startSheet: y, hist: [{ y: e.clientY, t: e.timeStamp }], moved: false };
  });
  grip.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dy) > 6) drag.moved = true;
    let next = drag.startSheet + dy;
    if (next < 0) next = -rubberband(-next, panel.offsetHeight);
    if (next > closedY) next = closedY + rubberband(next - closedY, panel.offsetHeight);
    apply(next);
    drag.hist.push({ y: e.clientY, t: e.timeStamp });
    if (drag.hist.length > 5) drag.hist.shift();
  });
  const end = (e: PointerEvent) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.moved) return; // a tap: the click handler toggles
    const a = d.hist[0];
    const b = d.hist[d.hist.length - 1];
    const v = b.t > a.t ? ((b.y - a.y) / (b.t - a.t)) * 1000 : 0; // px/s
    const landing = y + project(v);
    setOpen(Math.abs(landing) < Math.abs(landing - closedY), v);
    e.preventDefault();
    suppressClick = true;
  };
  let suppressClick = false;
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
  grip.addEventListener('click', () => {
    if (suppressClick) { suppressClick = false; return; }
    if (!mq.matches) return;
    measure();
    setOpen(!open);
  });

}
