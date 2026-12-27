import { type Ref, nextTick, onMounted, shallowRef, watch } from 'vue';

// How far from the end still counts as the end, in pixels: a scroll rarely stops on it.
const END_MARGIN = 24;

export interface EndInView {
  // For the scroll event of the region.
  readonly follow: () => void;
  // Goes to the end, wherever the user reads.
  readonly goToEnd: () => void;
}

// Keeps the end of a region in view while its content grows, unless the user went up to read.
export function useEndInView(region: Readonly<Ref<HTMLElement | null>>, getContent: () => unknown): EndInView {
  const isAtEnd = shallowRef(true);

  function showEnd(): void {
    if (isAtEnd.value && region.value) region.value.scrollTop = region.value.scrollHeight;
  }

  onMounted(showEnd);
  // What a widget draws, such as Markdown, comes after the update of the region.
  watch(getContent, () => nextTick(showEnd), { flush: 'post' });

  return {
    follow: () => {
      const element = region.value;
      if (element) isAtEnd.value = element.scrollHeight - element.scrollTop - element.clientHeight <= END_MARGIN;
    },
    goToEnd: () => {
      isAtEnd.value = true;
      showEnd();
    },
  };
}
