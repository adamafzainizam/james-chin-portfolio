// Dev-only harness for src/hero3d (served by `vite` at /src/hero3d/dev.html;
// not part of the production build). window.__hero drives it from automation.
import '@fontsource/geist-mono/latin-500.css';
import { mountHero, type Measure, type PlanState } from './index';

const host = document.getElementById('host')!;
const hud = document.getElementById('hud')!;
const hero = mountHero(host);
let m: Measure | null = null, s: PlanState | null = null;
const show = () => { hud.textContent = `${JSON.stringify(m)}\n${JSON.stringify(s)}\nready=${host.dataset.ready ?? ''} webgl=${host.dataset.webgl ?? ''}`; };
hero.onMeasure((x) => { m = x; show(); });
hero.onState((x) => { s = x; show(); });
declare global { interface Window { __hero: unknown } }
window.__hero = { hero, host, measures: () => m };
