import type { Text } from '#shared/i18n/text.ts';
import { h } from './dom.ts';
import { buildIcon } from './icons.ts';
import { placePopover } from './ui/overlays/popover.ts';

export interface MenuItem {
  label: Text | string;
  onSelect(): void;
  isDanger?: boolean;
}

const anchorsClosedByPointer = new WeakSet<HTMLElement>();

export function buildMenuButton(label: Text | string, isDisabled: boolean, items: MenuItem[]): HTMLButtonElement {
  const button = h(
    'button',
    {
      class: 'row-menu-button',
      type: 'button',
      title: label,
      'aria-label': label,
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
      disabled: isDisabled,
      onClick: () => openMenu(button, items),
    },
    buildIcon('more'),
  );
  return button;
}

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
