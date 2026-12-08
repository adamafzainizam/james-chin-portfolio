// Phosphor icons (regular weight), inlined at build time. Any element with
// data-icon="name" gets the matching SVG; icons are always decorative here,
// so the control carrying them provides the accessible name.
import sun from '@phosphor-icons/core/regular/sun.svg?raw';
import moon from '@phosphor-icons/core/regular/moon.svg?raw';
import arrowRight from '@phosphor-icons/core/regular/arrow-right.svg?raw';
import arrowLeft from '@phosphor-icons/core/regular/arrow-left.svg?raw';
import undo from '@phosphor-icons/core/regular/arrow-counter-clockwise.svg?raw';
import redo from '@phosphor-icons/core/regular/arrow-clockwise.svg?raw';
import reset from '@phosphor-icons/core/regular/arrows-counter-clockwise.svg?raw';
import download from '@phosphor-icons/core/regular/download-simple.svg?raw';
import hand from '@phosphor-icons/core/regular/hand-grabbing.svg?raw';
import scan from '@phosphor-icons/core/regular/scan-smiley.svg?raw';
import x from '@phosphor-icons/core/regular/x.svg?raw';
import warning from '@phosphor-icons/core/regular/warning-circle.svg?raw';
import check from '@phosphor-icons/core/regular/check.svg?raw';
import github from '@phosphor-icons/core/regular/github-logo.svg?raw';
import caret from '@phosphor-icons/core/regular/caret-up.svg?raw';
import arrows from '@phosphor-icons/core/regular/arrows-left-right.svg?raw';

const icons: Record<string, string> = {
  sun, moon, 'arrow-right': arrowRight, 'arrow-left': arrowLeft, undo, redo, reset,
  download, hand, scan, x, warning, check, github, caret, arrows,
};

export function icon(name: string): string {
  const svg = icons[name];
  if (!svg) throw new Error(`Unknown icon: ${name}`);
  return svg.replace('<svg ', '<svg aria-hidden="true" focusable="false" class="icon" ');
}

export function hydrateIcons(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
    el.innerHTML = icon(el.dataset.icon!);
  });
}
