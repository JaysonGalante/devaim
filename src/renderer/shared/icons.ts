import { h } from './dom.ts';

const STROKE = 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
const FOLDER_PATH =
  'M1.75 4.25c0-.83.67-1.5 1.5-1.5h2.9l1.5 1.5h5.1c.83 0 1.5.67 1.5 1.5v6c0 .83-.67 1.5-1.5 1.5H3.25c-.83 0-1.5-.67-1.5-1.5z';

const ICONS = {
  chevron: `<path d="M6 4l4 4-4 4" ${STROKE}/>`,
  folder: `<path d="${FOLDER_PATH}" ${STROKE}/>`,
  'folder-plus': `<path d="${FOLDER_PATH}" ${STROKE}/><path d="M8 7v4M6 9h4" ${STROKE}/>`,
  plus: `<path d="M8 3v10M3 8h10" ${STROKE}/>`,
  bell: `<path d="M4 11.5V7a4 4 0 0 1 8 0v4.5l1 1H3zM6.5 14a1.5 1.5 0 0 0 3 0" ${STROKE}/>`,
  more: '<circle cx="3.5" cy="8" r="1.3" fill="currentColor"/><circle cx="8" cy="8" r="1.3" fill="currentColor"/><circle cx="12.5" cy="8" r="1.3" fill="currentColor"/>',
  'collapse-all': `<path d="M4.5 2.5L8 6l3.5-3.5M4.5 13.5L8 10l3.5 3.5" ${STROKE}/>`,
  'expand-all': `<path d="M4.5 6L8 2.5 11.5 6M4.5 10L8 13.5l3.5-3.5" ${STROKE}/>`,
};

export type IconName = keyof typeof ICONS;

export function buildIcon(name: IconName): HTMLSpanElement {
  const icon = h('span', { class: 'icon', 'aria-hidden': 'true' });
  icon.innerHTML = `<svg viewBox="0 0 16 16" focusable="false">${ICONS[name]}</svg>`;
  return icon;
}
