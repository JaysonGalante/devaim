import { type Ref, nextTick, onMounted, onScopeDispose, shallowRef, watch } from 'vue';

// How far from the end still counts as the end, in pixels: a scroll rarely stops on it.
const END_MARGIN = 24;

export interface EndInView {
  // For the scroll event of the region.
  readonly follow: () => void;
  // Goes to the end, wherever the user reads.
  readonly goToEnd: () => void;
  // Shows an element from its start when it is higher than the region, such as a card to read before its buttons. Null once it has
  // gone: the end comes back in view.
  readonly readFromStart: (element: HTMLElement | null) => void;
}

// Keeps the end of a region in view while its content grows, or while the region itself changes, unless the user went up to read:
// its tab shows again, or the message under it takes more lines.
export function useEndInView(region: Readonly<Ref<HTMLElement | null>>, getContent: () => unknown): EndInView {
  const isAtEnd = shallowRef(true);
  let isHeld = false;
  let lastTop = 0;

  function showEnd(): void {
    if (!isAtEnd.value || !region.value) return;
    region.value.scrollTop = region.value.scrollHeight;
    lastTop = region.value.scrollTop;
  }

  const resizes = new ResizeObserver(showEnd);
  onMounted(() => {
    showEnd();
    if (region.value) resizes.observe(region.value);
  });
  onScopeDispose(() => {
    resizes.disconnect();
  });
  // What a widget draws, such as Markdown, comes after the update of the region.
  watch(getContent, () => nextTick(showEnd), { flush: 'post' });

  function goToEnd(): void {
    isAtEnd.value = true;
    showEnd();
  }

  return {
    follow: () => {
      const element = region.value;
      if (!element) return;
      const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
      // A trackpad goes up by a few pixels at a time: the first ones already tell that the user leaves the end.
      isAtEnd.value = distance <= (element.scrollTop < lastTop ? 1 : END_MARGIN);
      lastTop = element.scrollTop;
    },
    goToEnd,
    readFromStart: (element) => {
      if (isHeld) goToEnd();
      isHeld = false;
      if (!element || !region.value || !isAtEnd.value) return;
      showEnd();
      const hidden = region.value.getBoundingClientRect().top - element.getBoundingClientRect().top;
      if (hidden <= 0) return;
      region.value.scrollTop -= hidden;
      isAtEnd.value = false;
      isHeld = true;
    },
  };
}
