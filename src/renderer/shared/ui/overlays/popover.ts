const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 4;

// Places a fixed popover, such as a menu, under its anchor, or over it when it does not fit under, and keeps it inside
// the window. The popover is already drawn: its size places it.
export function placePopover(popover: HTMLElement, anchor: HTMLElement): void {
  const anchorBox = anchor.getBoundingClientRect();
  const fitsBelow = anchorBox.bottom + ANCHOR_GAP + popover.offsetHeight + VIEWPORT_MARGIN <= window.innerHeight;
  const top = fitsBelow ? anchorBox.bottom + ANCHOR_GAP : anchorBox.top - ANCHOR_GAP - popover.offsetHeight;
  const left = Math.min(anchorBox.left, window.innerWidth - popover.offsetWidth - VIEWPORT_MARGIN);
  popover.style.top = `${String(Math.max(VIEWPORT_MARGIN, top))}px`;
  popover.style.left = `${String(Math.max(VIEWPORT_MARGIN, left))}px`;
}
