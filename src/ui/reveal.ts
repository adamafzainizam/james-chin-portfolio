// One-shot reveals for things that are drawn as you reach them: osteotomy
// dividers, the logo, the calipers on each result. Content is visible by
// default; the class only exists when JS runs and motion is allowed.
export function initReveals() {
  const els = document.querySelectorAll<HTMLElement>('[data-reveal]');
  if (!('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('is-in'));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('is-in');
      io.unobserve(e.target);
    }
  }, { rootMargin: '0px 0px -12% 0px', threshold: 0.2 });
  els.forEach((el) => io.observe(el));
}
