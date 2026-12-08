// Bundle-split check (not part of the site build). A page that imports the
// scan module statically, as the page module would. Run:
//   node src/scan/tools/bundle-check.mjs
// and confirm that the entry chunk holds only the small wrapper while ui,
// engine, MediaPipe and the CSS land in separate lazy chunks.
import { startScan } from '../index';
document.querySelector('button')?.addEventListener('click', () => void startScan(document.body));
