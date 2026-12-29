import { type Ref, computed, shallowRef } from 'vue';
import { useFocusFallback } from '#renderer/shared/ui/index.ts';

export interface LineFocus {
  // The line that the Tab key goes to: the last one with the focus.
  readonly current: Readonly<Ref<number>>;
  readonly focusLine: (index: number) => void;
  readonly onLineFocus: (index: number) => void;
  readonly onLineKeydown: (event: KeyboardEvent, index: number) => void;
}

// How far Page Up and Page Down move when the height of the lines is not known.
const DEFAULT_PAGE_LINES = 20;
const KEY_TARGETS: Partial<Record<string, (index: number, pageLines: number) => number>> = {
  ArrowDown: (index) => index + 1,
  ArrowUp: (index) => index - 1,
  PageDown: (index, pageLines) => index + pageLines,
  PageUp: (index, pageLines) => index - pageLines,
  Home: () => 0,
  End: () => Infinity,
};

// The keyboard in the lines of a diff, each an element with a data-line. The arrow keys, Page Up, Page Down, Home and End
// move between them.
export function useLineFocus(view: Readonly<Ref<HTMLElement | null>>, lineCount: () => number): LineFocus {
  const lastFocused = shallowRef(0);
  const current = computed(() => Math.min(lastFocused.value, lineCount() - 1));

  function listLines(): HTMLElement[] {
    return [...(view.value?.querySelectorAll<HTMLElement>('[data-line]') ?? [])];
  }

  function countPageLines(line: HTMLElement): number {
    // offsetHeight is rounded: over a page, the difference is more than a line.
    const count = Math.floor((view.value?.clientHeight ?? 0) / line.getBoundingClientRect().height) - 1;
    return Number.isFinite(count) ? Math.max(1, count) : DEFAULT_PAGE_LINES;
  }

  function focusLine(index: number): void {
    const lines = listLines();
    const line = lines[Math.max(0, Math.min(index, lines.length - 1))];
    // The focus alone would put the line in the middle each time it goes out of view.
    line?.focus({ preventScroll: true });
    line?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // A new read can take away the line with the focus. The keyboard then goes on from the last line.
  useFocusFallback(view, () => listLines()[current.value]);

  return {
    current,
    focusLine,
    onLineFocus: (index) => {
      lastFocused.value = index;
    },
    onLineKeydown(event, index) {
      const findTarget = KEY_TARGETS[event.key];
      if (!findTarget || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      focusLine(findTarget(index, countPageLines(event.currentTarget as HTMLElement)));
    },
  };
}
