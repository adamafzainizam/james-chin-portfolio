// Dark by default, light by OS preference, and a persisted override in the
// footer. The inline script in index.html applies a saved choice before paint.
import { icon } from './icons';
import { reducedMotion } from '../lib/env';

const KEY = 'jc-theme';
const prefersLight = matchMedia('(prefers-color-scheme: light)');

const current = (): 'light' | 'dark' =>
  (document.documentElement.dataset.theme as 'light' | 'dark' | undefined) ??
  (prefersLight.matches ? 'light' : 'dark');

export function initTheme(button: HTMLButtonElement) {
  const label = button.querySelector('.theme-label')!;
  const iconSlot = button.querySelector<HTMLElement>('[data-icon]')!;

  const sync = () => {
    const next = current() === 'dark' ? 'light' : 'dark';
    label.textContent = next === 'light' ? 'Light theme' : 'Dark theme';
    iconSlot.innerHTML = icon(next === 'light' ? 'sun' : 'moon');
    button.setAttribute('aria-label', `Switch to ${next} theme`);
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', bg));
  };

  button.addEventListener('click', () => {
    const next = current() === 'dark' ? 'light' : 'dark';
    const apply = () => {
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem(KEY, next); } catch { /* private mode */ }
      sync();
    };
    // A short cross-fade instead of a hard brightness jump.
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (doc.startViewTransition && !reducedMotion.matches) doc.startViewTransition(apply);
    else apply();
  });
  prefersLight.addEventListener('change', sync);
  sync();
}
