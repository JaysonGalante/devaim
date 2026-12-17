import { afterEach, describe, expect, it, vi } from 'vitest';
import { placePopover } from './popover.ts';

const WINDOW = { width: 1000, height: 600 };
const POPOVER = { width: 200, height: 120 };

afterEach(() => {
  vi.restoreAllMocks();
});

describe('placePopover', () => {
  it('places the popover 4px under its anchor, from its left edge', () => {
    expect(place({ top: 100, bottom: 124, left: 300 })).toEqual({ top: '128px', left: '300px' });
  });

  it('places it over its anchor when it does not fit under', () => {
    expect(place({ top: 500, bottom: 524, left: 300 })).toEqual({ top: '376px', left: '300px' });
  });

  it('keeps it 8px inside the window, on the right and at the top', () => {
    expect(place({ top: 20, bottom: 580, left: 900 })).toEqual({ top: '8px', left: '792px' });
  });
});

function place(anchorBox: { top: number; bottom: number; left: number }): { top: string; left: string } {
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(WINDOW.width);
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(WINDOW.height);
  const anchor = document.createElement('button');
  vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: anchorBox.left, y: anchorBox.top, height: anchorBox.bottom - anchorBox.top }),
  );
  const popover = document.createElement('div');
  Object.defineProperties(popover, { offsetWidth: { value: POPOVER.width }, offsetHeight: { value: POPOVER.height } });

  placePopover(popover, anchor);

  return { top: popover.style.top, left: popover.style.left };
}
