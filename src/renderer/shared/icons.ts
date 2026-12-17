import { h } from './dom.ts';
import { ICONS, type IconName, type IconShape } from './ui/icons.ts';

export type { IconName } from './ui/icons.ts';

const STROKE = 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';

export function buildIcon(name: IconName): HTMLSpanElement {
  const icon = h('span', { class: 'icon', 'aria-hidden': 'true' });
  icon.innerHTML = `<svg viewBox="0 0 16 16" focusable="false">${ICONS[name].map(drawShape).join('')}</svg>`;
  return icon;
}

function drawShape(shape: IconShape): string {
  if ('line' in shape) return `<path d="${shape.line}" ${STROKE}/>`;
  const [cx, cy, radius] = shape.dot;
  return `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="currentColor"/>`;
}
