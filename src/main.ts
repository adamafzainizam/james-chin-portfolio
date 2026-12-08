import './style.css';
import { hydrateIcons } from './ui/icons';
import { initTheme } from './ui/theme';
import { initReveals } from './ui/reveal';
import { initHero } from './sections/hero';
import { initWork } from './sections/work';
import { initContact } from './sections/contact';
import { initRoutes } from './sections/route';

hydrateIcons();
initRoutes();
initHero();
initWork();
initContact();
initReveals();
initTheme(document.querySelector<HTMLButtonElement>('#theme-toggle')!);

// The method strip hands the visitor to the studio: go to the hero and put
// focus on the projection slider, ready for the arrow keys.
document.querySelector('#open-studio')?.addEventListener('click', (e) => {
  e.preventDefault();
  const slider = document.querySelector<HTMLInputElement>('#projection')!;
  document.querySelector('#top')!.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  slider.focus({ preventScroll: true });
});
