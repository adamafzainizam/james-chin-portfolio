// Hash routes. Section anchors (#work) scroll as usual; anything shaped like a
// path (#/something) is a page that does not exist, so it gets the 404.
import { lateral, fadeDef } from '../lib/profile';

export function initRoutes() {
  const page = document.querySelector<HTMLElement>('#page')!;
  const nf = document.querySelector<HTMLElement>('#not-found')!;
  const title = document.querySelector<HTMLElement>('#nf-title')!;
  const svg = document.querySelector<SVGSVGElement>('#nf-profile')!;
  const baseTitle = document.title;

  // A profile that stops at the lower lip, with the missing chin dashed in.
  const missing = lateral({ proj: -26, drop: -14, fold: 6 });
  const expected = lateral({});
  svg.innerHTML = `
    ${fadeDef('nf-fade')}
    <path class="face" fill="url(#nf-fade)" d="${missing.fill}"/>
    <path class="ghost" d="${expected.line}"/>
    <path class="contour" d="${missing.line}"/>`;

  let wasRoute = false;
  const apply = () => {
    const route = location.hash.startsWith('#/');
    nf.hidden = !route;
    page.hidden = route;
    document.title = route ? `No chin found. ${baseTitle}` : baseTitle;
    if (route) {
      window.scrollTo(0, 0);
      title.focus();
    } else if (wasRoute) {
      // Coming back: layout (and any pinned sections) need to settle first.
      requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'));
        const id = location.hash.slice(1);
        (id ? document.getElementById(id) : null)?.scrollIntoView();
        document.querySelector<HTMLElement>('#main')?.focus({ preventScroll: true });
      });
    }
    wasRoute = route;
  };
  addEventListener('hashchange', apply);
  apply();
}
