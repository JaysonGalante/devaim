import { type Ref, onBeforeUpdate, onUpdated } from 'vue';

// Keeps the keyboard in a list whose items come and go. The item with the focus can leave the list, such as a file once the
// agent commits it. The keyboard then goes on from the next item still listed. When none is, such as once a rebase wrote
// every commit again, it goes on from the item at the same place, from the last one, or from the list once it is empty.
// Each button of the list has a data-item that tells it from the others.
export function useKeptFocus(list: Readonly<Ref<HTMLElement | null>>): void {
  let focused: { index: number; nextItems: string[] } | null = null;

  function listButtons(): HTMLElement[] {
    return [...(list.value?.querySelectorAll<HTMLElement>('button[data-item]') ?? [])];
  }

  onBeforeUpdate(() => {
    const buttons = listButtons();
    const index = buttons.findIndex((button) => button === document.activeElement);
    focused = index === -1 ? null : { index, nextItems: buttons.slice(index).map((button) => button.dataset.item ?? '') };
  });
  onUpdated(() => {
    if (!focused || document.activeElement !== document.body) return;
    const buttons = listButtons();
    const next = focused.nextItems.map((item) => buttons.find((button) => button.dataset.item === item)).find(Boolean);
    (next ?? buttons[focused.index] ?? buttons.at(-1) ?? list.value)?.focus({ preventScroll: true });
  });
}
