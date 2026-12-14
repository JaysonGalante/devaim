import { text } from '#shared/i18n/text.ts';
import { h } from './dom.ts';
import { readStoredValue, storeValue } from './local-preferences.ts';

const MIN_RATIO = 0.25;
const MAX_RATIO = 0.75;
const DEFAULT_RATIO = 0.5;
const KEYBOARD_STEP = 0.02;

export function createSplitPanes(startElement: HTMLElement, endElement: HTMLElement, { storageKey }: { storageKey: string }): HTMLElement {
  const divider = h('div', {
    class: 'split-divider',
    role: 'separator',
    tabindex: '0',
    'aria-orientation': 'vertical',
    'aria-label': text('shared.splitPanes.resizeLabel'),
  });
  const element = h(
    'div',
    { class: 'split-panes' },
    h('div', { class: 'split-pane' }, startElement),
    divider,
    h('div', { class: 'split-pane' }, endElement),
  );
  let ratio = Number(readStoredValue(storageKey)) || DEFAULT_RATIO;
  applyRatio(ratio);

  divider.addEventListener('pointerdown', (event) => {
    divider.setPointerCapture(event.pointerId);
    const move = (moveEvent: PointerEvent) => {
      const bounds = element.getBoundingClientRect();
      applyRatio((moveEvent.clientX - bounds.left) / bounds.width);
    };
    divider.addEventListener('pointermove', move);
    divider.addEventListener(
      'pointerup',
      () => {
        divider.removeEventListener('pointermove', move);
        storeValue(storageKey, String(ratio));
      },
      { once: true },
    );
  });
  divider.addEventListener('keydown', (event) => {
    const step = ({ ArrowLeft: -KEYBOARD_STEP, ArrowRight: KEYBOARD_STEP } as Record<string, number>)[event.key];
    if (!step) return;
    event.preventDefault();
    applyRatio(ratio + step);
    storeValue(storageKey, String(ratio));
  });
  return element;

  function applyRatio(value: number): void {
    ratio = Math.min(MAX_RATIO, Math.max(MIN_RATIO, value));
    element.style.setProperty('--split-ratio', String(ratio));
    divider.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
  }
}
