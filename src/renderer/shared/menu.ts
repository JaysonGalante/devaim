import type { Text } from '#shared/i18n/text.ts';
import { h } from './dom.ts';

export interface MenuItem {
  label: Text | string;
  onSelect(): void;
  isDanger?: boolean;
}

const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 4;
const anchorsClosedByPointer = new WeakSet<HTMLElement>();

export function openMenu(anchor: HTMLElement, items: MenuItem[]): void {
  if (anchorsClosedByPointer.delete(anchor)) return;
  const buttons = items.map((item) =>
    h(
      'button',
      {
        class: `menu-item${item.isDanger ? ' is-danger' : ''}`,
        type: 'button',
        role: 'menuitem',
        tabindex: '-1',
        onClick: () => choose(item),
      },
      item.label,
    ),
  );
  const menu = h('div', { class: 'menu', role: 'menu', onKeydown: moveFocus }, buttons);
  document.body.append(menu);
  placePopover(menu, anchor);
  anchor.setAttribute('aria-expanded', 'true');
  buttons[0]?.focus();
  document.addEventListener('pointerdown', closeOnOutsidePointer, true);

  function choose(item: MenuItem): void {
    close();
    item.onSelect();
  }

  function close(): void {
    document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
    menu.remove();
    anchor.setAttribute('aria-expanded', 'false');
    anchor.focus();
  }

  function closeOnOutsidePointer(event: PointerEvent): void {
    const target = event.target as Node;
    if (menu.contains(target)) return;
    if (anchor.contains(target)) anchorsClosedByPointer.add(anchor);
    close();
  }

  function moveFocus(event: KeyboardEvent): void {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(index + step + buttons.length) % buttons.length]?.focus();
  }
}

export function placePopover(menu: HTMLElement, anchor: HTMLElement): void {
  const anchorBox = anchor.getBoundingClientRect();
  const fitsBelow = anchorBox.bottom + ANCHOR_GAP + menu.offsetHeight + VIEWPORT_MARGIN <= window.innerHeight;
  const top = fitsBelow ? anchorBox.bottom + ANCHOR_GAP : anchorBox.top - ANCHOR_GAP - menu.offsetHeight;
  const left = Math.min(anchorBox.left, window.innerWidth - menu.offsetWidth - VIEWPORT_MARGIN);
  menu.style.top = `${Math.max(VIEWPORT_MARGIN, top)}px`;
  menu.style.left = `${Math.max(VIEWPORT_MARGIN, left)}px`;
}
