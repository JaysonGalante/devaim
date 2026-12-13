import { h } from './dom.ts';

export function openModal<Result>(
  label: string,
  build: (close: (result: Result | null) => void) => HTMLElement,
  { size = 'wide' }: { size?: 'wide' | 'narrow' } = {},
): Promise<Result | null> {
  return new Promise((resolve) => {
    let result: Result | null = null;
    const dialog = h('dialog', { class: `dialog dialog-${size}`, 'aria-label': label });
    const close = (value: Result | null) => {
      result = value;
      dialog.close();
    };
    dialog.append(build(close));
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(result);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}
