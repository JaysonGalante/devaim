import { type Ref, nextTick, onMounted, onScopeDispose, watch } from 'vue';

// How far from the end still counts as the end, in pixels: a scroll rarely stops on it.
const END_MARGIN = 24;

export interface EndInView {
  // For the scroll event of the region.
  readonly follow: () => void;
  // Moves nothing until resume(), such as while a line unfolds: its place then counts as that of the user.
  readonly pause: () => void;
  readonly resume: () => void;
  // Goes to the end, wherever the user reads.
  readonly goToEnd: () => void;
  // Shows what the user has to answer, from its start, and holds it still until the next one, or null for none. A user who reads
  // higher stays there.
  readonly holdCard: (element: HTMLElement | null) => void;
}

interface HeldCard {
  readonly element: HTMLElement;
  // From the top of the region. Null until the region shows.
  offset: number | null;
  // Whether the user has not scrolled since the card came.
  isUntouched: boolean;
}

// Where a region stays while its content grows: at its end, unless the user went up to read, or on a card that waits for an answer.
// It stays there too when the region itself changes: its tab shows again, or the message under it takes more lines.
export function useEndInView(region: Readonly<Ref<HTMLElement | null>>, getContent: () => unknown): EndInView {
  let isAtEnd = true;
  let isPaused = false;
  let card: HeldCard | null = null;
  // The last place, and the size of the region there.
  let lastTop = 0;
  let lastSize = '';

  function scrollTo(box: HTMLElement, top: number): void {
    box.scrollTop = top;
    lastTop = box.scrollTop;
  }

  const readOffset = (box: HTMLElement, element: HTMLElement) => element.getBoundingClientRect().top - box.getBoundingClientRect().top;
  const isInView = (box: HTMLElement, { offset }: HeldCard) => offset === null || offset < box.clientHeight;

  // Its start comes at the top of the region, or lower when the content ends before: the user reads it, then finds its buttons.
  function showCard(box: HTMLElement, held: HeldCard): void {
    if (box.clientHeight === 0) return;
    scrollTo(box, box.scrollTop + readOffset(box, held.element));
    held.offset = readOffset(box, held.element);
  }

  function update(): void {
    const box = region.value;
    if (!box || isPaused) return;
    if (!card) {
      if (isAtEnd) scrollTo(box, box.scrollHeight);
      return;
    }
    if (card.offset === null || !isInView(box, card) || !card.element.isConnected) return;
    scrollTo(box, box.scrollTop + readOffset(box, card.element) - card.offset);
  }

  function readPlace(): void {
    const box = region.value;
    // A hidden region has no place. The browser also scrolls by itself as the region changes: resize() then puts the user back.
    if (!box || box.clientHeight === 0 || readSize(box) !== lastSize) return;
    if (card) {
      card.offset = readOffset(box, card.element);
      card.isUntouched &&= Math.abs(box.scrollTop - lastTop) < 1;
    } else {
      const distance = box.scrollHeight - box.scrollTop - box.clientHeight;
      // A trackpad goes up by a few pixels at a time: the first ones already tell that the user leaves the end.
      isAtEnd = distance <= (box.scrollTop < lastTop ? 1 : END_MARGIN);
    }
    lastTop = box.scrollTop;
  }

  function resize(): void {
    const box = region.value;
    if (!box) return;
    lastSize = readSize(box);
    if (card?.isUntouched) showCard(box, card);
    else update();
  }

  const resizes = new ResizeObserver(resize);
  onMounted(() => {
    resize();
    if (region.value) resizes.observe(region.value);
  });
  onScopeDispose(() => {
    resizes.disconnect();
  });
  // What a widget draws, such as Markdown, comes after the update of the region.
  watch(getContent, () => nextTick(update), { flush: 'post' });

  return {
    follow: () => {
      if (!isPaused) readPlace();
    },
    pause: () => {
      isPaused = true;
    },
    resume: () => {
      isPaused = false;
      readPlace();
    },
    goToEnd: () => {
      card = null;
      isAtEnd = true;
      update();
    },
    holdCard: (element) => {
      const box = region.value;
      if (!box) return;
      if (card) isAtEnd = isInView(box, card);
      card = element && isAtEnd ? { element, offset: null, isUntouched: true } : null;
      if (card) showCard(box, card);
      else update();
    },
  };
}

function readSize({ clientWidth, clientHeight }: HTMLElement): string {
  return `${String(clientWidth)} × ${String(clientHeight)}`;
}
