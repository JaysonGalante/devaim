import { type Ref, nextTick, onMounted, onScopeDispose, watch } from 'vue';

// How far from the end still counts as the end, in pixels: a scroll rarely stops on it.
const END_MARGIN = 24;
// How long after a gesture a scroll is still that of the user.
const GESTURE_MS = 1000;

export interface EndInView {
  // For the scroll event of the region.
  readonly follow: () => void;
  // For what a user does in the region to scroll it, such as with the wheel or a key.
  readonly noteGesture: () => void;
  // Moves nothing until resume(), such as while a line unfolds: its place then counts as that of the user.
  readonly pause: () => void;
  readonly resume: () => void;
  // Goes to the end, wherever the user reads, and stays there until what they sent is there.
  readonly goToEnd: (untilSent: Promise<void>) => void;
  // Shows what the user has to answer, from its start, and holds it still until the next one, or null for none. A user who reads
  // higher stays there, and the card is held once they come down to it.
  readonly holdCard: (element: HTMLElement | null) => void;
}

interface HeldCard {
  readonly element: HTMLElement;
  // From the top of the region. Null until the card has a place.
  offset: number | null;
  // Whether the card shows from its start, and the user has not scrolled since.
  isUntouched: boolean;
}

// Where a region stays while its content grows: at its end, unless the user went up to read, or on a card that waits for an answer.
// It stays there too when the region itself changes: its tab shows again, or the message under it takes more lines.
export function useEndInView(region: Readonly<Ref<HTMLElement | null>>, getContent: () => unknown): EndInView {
  let isAtEnd = true;
  let isPaused = false;
  let isEndWanted = false;
  let card: HeldCard | null = null;
  // The last place, and the size of the region there.
  let lastTop = 0;
  let lastSize = '';
  let shownHeight = 0;
  let gestureAt = -GESTURE_MS;

  function scrollTo(box: HTMLElement, top: number): void {
    box.scrollTop = top;
    lastTop = box.scrollTop;
  }

  const isHidden = (box: HTMLElement) => box.clientHeight === 0;
  const readOffset = (box: HTMLElement, element: HTMLElement) => element.getBoundingClientRect().top - box.getBoundingClientRect().top;
  const isInView = ({ offset }: HeldCard) => offset !== null && offset < shownHeight;

  // Its start comes at the top of the region, or lower when the content ends before: the user reads it, then finds its buttons.
  function showCard(box: HTMLElement, held: HeldCard): void {
    scrollTo(box, box.scrollTop + readOffset(box, held.element));
    held.offset = readOffset(box, held.element);
  }

  function update(): void {
    const box = region.value;
    if (!box || isPaused || isHidden(box)) return;
    if (isEndWanted || (!card && isAtEnd)) scrollTo(box, box.scrollHeight);
    if (!card?.element.isConnected) return;
    if (!isEndWanted && card.offset !== null && isInView(card)) {
      scrollTo(box, box.scrollTop + readOffset(box, card.element) - card.offset);
    }
    card.offset = readOffset(box, card.element);
  }

  function readPlace(): void {
    const box = region.value;
    // A hidden region has no place. The browser also scrolls by itself as the region changes: resize() then puts the user back.
    if (!box || isHidden(box) || readSize(box) !== lastSize) return;
    const isMoved = Math.abs(box.scrollTop - lastTop) >= 1;
    if (isMoved) isEndWanted = false;
    if (card) {
      card.isUntouched &&= card.offset !== null && !isMoved;
      card.offset = readOffset(box, card.element);
    } else {
      const distance = box.scrollHeight - box.scrollTop - box.clientHeight;
      // A trackpad goes up by a few pixels at a time: the first ones already tell that the user leaves the end. The browser moves the
      // region by a line too, as the message under it changes.
      const isLeaving = box.scrollTop < lastTop && performance.now() - gestureAt < GESTURE_MS;
      isAtEnd = distance <= (isLeaving ? 1 : END_MARGIN);
    }
    lastTop = box.scrollTop;
  }

  function resize(): void {
    const box = region.value;
    if (!box) return;
    lastSize = readSize(box);
    if (isHidden(box)) return;
    shownHeight = box.clientHeight;
    if (card?.isUntouched && !isPaused) showCard(box, card);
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
    noteGesture: () => {
      gestureAt = performance.now();
    },
    pause: () => {
      isPaused = true;
    },
    resume: () => {
      isPaused = false;
      readPlace();
    },
    goToEnd: (untilSent) => {
      isAtEnd = true;
      isEndWanted = true;
      if (card) card.isUntouched = false;
      update();
      void untilSent.then(() =>
        nextTick(() => {
          update();
          isEndWanted = false;
        }),
      );
    },
    holdCard: (element) => {
      const box = region.value;
      if (!box) return;
      // A card that never had a place came while the user followed the end.
      if (card) isAtEnd = isEndWanted || card.isUntouched || isInView(card);
      card = element && { element, offset: null, isUntouched: isAtEnd };
      // What the agent asks comes before what the user has just sent.
      if (card) isEndWanted = false;
      if (card?.isUntouched && !isPaused && !isHidden(box)) showCard(box, card);
      else update();
    },
  };
}

function readSize({ clientWidth, clientHeight }: HTMLElement): string {
  return `${String(clientWidth)} × ${String(clientHeight)}`;
}
