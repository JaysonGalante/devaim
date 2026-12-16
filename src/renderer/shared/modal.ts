import type { Text } from '#shared/i18n/text.ts';
import { h } from './dom.ts';

export function openModal<Result>(
  label: Text | string,
  build: (close: (result: Result | null) => void) => HTMLElement,
  {
    size = 'wide',
    describedBy,
    canClose,
    onClose,
  }: { size?: 'wide' | 'narrow'; describedBy?: string[]; canClose?: () => boolean; onClose?: () => void } = {},
): Promise<Result | null> {
  return new Promise((resolve) => {
    let result: Result | null = null;
    const opener = document.activeElement;
    const dialog = h('dialog', { class: `dialog dialog-${size}`, 'aria-label': label, 'aria-describedby': describedBy?.join(' ') });
    const close = (value: Result | null) => {
      result = value;
      dialog.close();
    };
    dialog.append(build(close));
    dialog.addEventListener('cancel', (event) => {
      if (canClose && !canClose()) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
      onClose?.();
      dialog.remove();
      focusRebuiltOpener(opener);
      resolve(result);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

function focusRebuiltOpener(opener: Element | null): void {
  if (!(opener instanceof HTMLElement) || opener.isConnected || !opener.dataset.focusKey) return;
  const copies = document.querySelectorAll<HTMLElement>(`[data-focus-key="${CSS.escape(opener.dataset.focusKey)}"]`);
  [...copies].find((copy) => copy.checkVisibility())?.focus();
}
