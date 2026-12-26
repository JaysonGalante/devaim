import { type Ref, onBeforeUpdate, onUpdated } from 'vue';

// Gives the focus to another element when an update takes away what had it in the root, such as a button once its work is
// done. The keyboard would go back to the top of the window.
export function useFocusFallback(root: Readonly<Ref<HTMLElement | null>>, findFallback: () => HTMLElement | null | undefined): void {
  let hadFocus = false;
  onBeforeUpdate(() => {
    hadFocus = root.value?.contains(document.activeElement) ?? false;
  });
  onUpdated(() => {
    if (hadFocus && document.activeElement === document.body) findFallback()?.focus({ preventScroll: true });
  });
}
