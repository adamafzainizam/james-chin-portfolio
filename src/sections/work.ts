// Selected work: four projects on a horizontal rail. With room and motion
// allowed, GSAP pins the section at the top of the viewport and the vertical
// scroll scrubs the rail sideways. Inside it, each project's notes trail the
// frame slightly, the way skin follows bone. Reduced motion or a narrow screen
// gets a plain vertical list, set up in CSS before any of this loads.
import { mountCompare } from '../ui/compare';
import { WORK } from '../lib/work';
import { whenIdle } from '../lib/env';

export function initWork() {
  document.querySelectorAll<HTMLElement>('[data-compare]').forEach((fig) => {
    const pair = WORK[fig.dataset.compare!];
    if (pair) mountCompare(fig, pair);
  });

  const rail = document.querySelector<HTMLElement>('#rail');
  const track = document.querySelector<HTMLElement>('#rail-track');
  if (!rail || !track) return;

  whenIdle(async () => {
    const [{ gsap }, { ScrollTrigger }] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger')]);
    gsap.registerPlugin(ScrollTrigger);
    const mm = gsap.matchMedia();

    mm.add('(min-width: 768px) and (prefers-reduced-motion: no-preference)', () => {
      rail.classList.add('is-pinned');
      rail.scrollLeft = 0;
      const distance = () => Math.max(0, track.scrollWidth - document.documentElement.clientWidth);

      const pan = gsap.to(track, {
        x: () => -distance(),
        ease: 'none',
        scrollTrigger: {
          trigger: rail,
          start: 'top top',
          end: () => `+=${distance()}`,
          pin: true,
          scrub: 1,
          invalidateOnRefresh: true,
          anticipatePin: 1,
        },
      });

      track.querySelectorAll<HTMLElement>('.project').forEach((p) => {
        const copy = p.querySelector('.project-copy');
        if (!copy) return;
        gsap.fromTo(copy, { x: 56 }, {
          x: -24,
          ease: 'none',
          scrollTrigger: { trigger: p, containerAnimation: pan, start: 'left right', end: 'right left', scrub: true },
        });
      });

      // Keyboard users tab through the projects; bring the focused one into
      // view by moving the page scroll to the matching point in the scrub.
      const onFocus = (e: FocusEvent) => {
        const st = pan.scrollTrigger;
        const item = (e.target as HTMLElement).closest<HTMLElement>('.rail-track > li');
        if (!st || !item) return;
        const d = distance();
        if (!d) return;
        const left = Math.min(d, Math.max(0, item.offsetLeft - parseFloat(getComputedStyle(track).paddingLeft)));
        const y = st.start + (left / d) * (st.end - st.start);
        if (Math.abs(window.scrollY - y) > 2) window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
      };
      track.addEventListener('focusin', onFocus);

      return () => {
        track.removeEventListener('focusin', onFocus);
        rail.classList.remove('is-pinned');
      };
    });

    // Fonts change text widths, so measure again once they are in.
    document.fonts?.ready.then(() => ScrollTrigger.refresh());

    // A deep link that arrived before the pin existed now points at the
    // wrong place; jump to it again.
    const id = location.hash.slice(1);
    if (id && !id.startsWith('/')) {
      ScrollTrigger.refresh();
      document.getElementById(id)?.scrollIntoView({ behavior: 'instant' as ScrollBehavior });
    }
  }, 1500);
}
