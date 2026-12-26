import { type Ref, onBeforeUpdate, onUpdated } from 'vue';

// Keeps the comment that the user writes, an element with a data-comment that has the focus, at the same height in a view that
// scrolls, while lines come and go above it. It moves nothing for a user who scrolled away from it.
export function useSteadyComment(view: Readonly<Ref<HTMLElement | null>>): void {
  let comment: Element | null = null;
  let top = 0;
  onBeforeUpdate(() => {
    comment = null;
    const focused = document.activeElement?.closest('[data-comment]');
    if (!view.value || !focused || !view.value.contains(focused)) return;
    const [place, frame] = [focused.getBoundingClientRect(), view.value.getBoundingClientRect()];
    if (place.bottom <= frame.top || place.top >= frame.bottom) return;
    comment = focused;
    top = place.top;
  });
  onUpdated(() => {
    if (comment?.isConnected && view.value) view.value.scrollTop += comment.getBoundingClientRect().top - top;
  });
}
