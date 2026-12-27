import { type Ref, onBeforeUpdate, onUpdated } from 'vue';

// Keeps the keyboard in a list whose items come and go. The item with the focus can leave the list, such as a file once the
// agent commits it. The keyboard then goes on from the next item still listed. When none is, such as once a rebase wrote
// every commit again, it goes on from the item at the same place, from the last one, or from the list once it is empty.
// Each button or link of the list has a data-item that tells it from the others. An item can also move, such as to another group:
// the browser takes the focus from it, and it gets it back. Those of one row share a data-row: when one of them goes, the keyboard
// stays on the row, on its first one.
export function useKeptFocus(list: Readonly<Ref<HTMLElement | null>>): void {
  let focused: { index: number; row: string | undefined; nextItems: string[] } | null = null;

  function listControls(): HTMLElement[] {
    return [...(list.value?.querySelectorAll<HTMLElement>(':is(button, a)[data-item]') ?? [])];
  }

  onBeforeUpdate(() => {
    const controls = listControls();
    const index = controls.indexOf(document.activeElement as HTMLElement);
    const nextItems = controls.slice(index).map((control) => control.dataset.item ?? '');
    focused = index === -1 ? null : { index, row: controls[index]?.dataset.row, nextItems };
  });
  onUpdated(() => {
    if (!focused || document.activeElement !== document.body) return;
    const controls = listControls();
    const { row, nextItems } = focused;
    const [same, ...next] = nextItems.map((item) => controls.find((control) => control.dataset.item === item));
    const inRow = row === undefined ? undefined : controls.find((control) => control.dataset.row === row);
    (same ?? inRow ?? next.find(Boolean) ?? controls[focused.index] ?? controls.at(-1) ?? list.value)?.focus({ preventScroll: true });
  });
}
