import { type Ref, nextTick, onBeforeUnmount, readonly, ref } from 'vue';
import { placePopover } from './popover.ts';

export interface Popover {
  readonly isOpen: Readonly<Ref<boolean>>;
  readonly toggle: () => void;
  // Closes the panel, and gives the focus back to the button. Nothing once it is closed: the user may be elsewhere.
  readonly close: () => void;
  // For the keydown and the focusout of the root.
  readonly closeOnEscape: (event: KeyboardEvent) => void;
  readonly followFocus: (event: FocusEvent) => void;
}

// A panel that a button opens over the window, and that leaves the window in reach. root holds both. The panel takes the focus,
// then opened tells the component, which may give it to a control of the panel. A second click on the button, Escape, a pointer
// pressed outside and the focus leaving close it, then closed tells the component. The panel takes the focus of a control of it
// that goes, such as a button that removes itself, and stays open. It closes when its screen hides.
export function usePopover(
  {
    root,
    button,
    panel,
  }: { root: Readonly<Ref<HTMLElement | null>>; button: Readonly<Ref<HTMLElement | null>>; panel: Readonly<Ref<HTMLElement | null>> },
  { hasButtonWidth = false, opened, closed }: { hasButtonWidth?: boolean; opened: () => void; closed?: () => void },
): Popover {
  const isOpen = ref(false);

  onBeforeUnmount(stopClosingOnOutsidePointer);

  async function open(): Promise<void> {
    isOpen.value = true;
    await nextTick();
    if (!panel.value || !button.value) return;
    if (hasButtonWidth) panel.value.style.width = `${String(button.value.offsetWidth)}px`;
    placePopover(panel.value, button.value);
    document.addEventListener('pointerdown', closeOnOutsidePointer, true);
    panel.value.focus();
    opened();
  }

  function hide(): void {
    if (!isOpen.value) return;
    isOpen.value = false;
    stopClosingOnOutsidePointer();
    closed?.();
  }

  function close(): void {
    if (!isOpen.value) return;
    hide();
    button.value?.focus();
  }

  async function takeLostFocus(): Promise<void> {
    await nextTick();
    if (document.activeElement !== document.body) return;
    panel.value?.focus();
    // A panel out of sight, such as once a notification opened another screen, takes no focus.
    if (document.activeElement === document.body) hide();
  }

  function closeOnOutsidePointer(event: PointerEvent): void {
    if (!isInside(event.target)) hide();
  }

  function isInside(target: EventTarget | null): boolean {
    return target instanceof Node && (root.value?.contains(target) ?? false);
  }

  function stopClosingOnOutsidePointer(): void {
    document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
  }

  return {
    isOpen: readonly(isOpen),
    toggle: () => {
      if (isOpen.value) close();
      else void open();
    },
    close,
    closeOnEscape: (event) => {
      if (event.key === 'Escape') close();
    },
    // The focus leaves for another control of the window, or with the window, as when the user goes to another app: the
    // panel closes. It goes nowhere when the control that had it is removed or disabled: the panel takes it.
    followFocus: (event) => {
      if (isInside(event.relatedTarget)) return;
      if (event.relatedTarget === null && document.hasFocus()) void takeLostFocus();
      else hide();
    },
  };
}
