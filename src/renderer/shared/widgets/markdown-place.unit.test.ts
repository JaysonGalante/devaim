import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { readMarkdownPlace, showMarkdownPlace } from './markdown-place.ts';

const PAGE_TOP = 100;

// A page scrolled by scrollTop, whose blocks have these heights, one under the other: happy-dom lays nothing out.
function drawPage(heights: number[], { scrollTop = 0 }: { scrollTop?: number } = {}) {
  const page = document.createElement('div');
  page.style.overflowY = 'auto';
  const article = document.createElement('article');
  article.style.overflowY = 'visible';
  const blocks: Element[] = heights.map((height, index) => {
    const block = document.createElement('p');
    const top = heights.slice(0, index).reduce((sum, value) => sum + value, 0);
    vi.spyOn(block, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, PAGE_TOP + top - page.scrollTop, 0, height));
    return block;
  });
  vi.spyOn(page, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, PAGE_TOP, 0, 200));
  article.append(...blocks);
  page.append(article);
  document.body.append(page);
  onTestFinished(() => {
    page.remove();
  });
  page.scrollTop = scrollTop;
  return { page, blocks };
}

describe('readMarkdownPlace', () => {
  it.each([
    { scrollTop: 0, expected: null, reason: 'the page is not scrolled' },
    { scrollTop: 1, expected: { block: 0, progress: 0.01 }, reason: 'the first block is just cut' },
    { scrollTop: 100, expected: { block: 1, progress: 0 }, reason: 'the second block is at the top' },
    { scrollTop: 250, expected: { block: 1, progress: 0.75 }, reason: 'the second block is cut' },
    { scrollTop: 900, expected: { block: 2, progress: 1 }, reason: 'the page is under the last block' },
  ])('gives $expected when $reason', ({ scrollTop, expected }) => {
    const { blocks } = drawPage([100, 200, 400], { scrollTop });

    expect(readMarkdownPlace(blocks)).toEqual(expected);
  });

  it('gives the start of the first block above which the page is scrolled', () => {
    const { blocks } = drawPage([100, 200], { scrollTop: 10 });
    vi.spyOn(blocks[0] as Element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, PAGE_TOP + 40, 0, 100));

    expect(readMarkdownPlace(blocks)).toEqual({ block: 0, progress: 0 });
  });

  it.each([{ heights: [] }, { heights: [100] }])('gives no place when nothing scrolls: $heights', ({ heights }) => {
    const { page, blocks } = drawPage(heights, { scrollTop: 10 });
    page.style.overflowY = 'visible';

    expect(readMarkdownPlace(blocks)).toBeNull();
  });
});

describe('showMarkdownPlace', () => {
  it.each([
    { place: { block: 1, progress: 0 }, scrollTop: 50, shown: 1, reason: 'the block at the top' },
    { place: { block: 2, progress: 0.5 }, scrollTop: 250, shown: 2, reason: 'the middle of the block at the top' },
    { place: { block: 7, progress: 0 }, scrollTop: 150, shown: 2, reason: 'the last block, for a document with fewer' },
  ])('scrolls the page from anywhere to have $reason', ({ place, scrollTop, shown }) => {
    const { page, blocks } = drawPage([50, 100, 200], { scrollTop: 30 });

    const block = showMarkdownPlace(blocks, place);

    expect({ scrollTop: page.scrollTop, shown: block && blocks.indexOf(block) }).toEqual({ scrollTop, shown });
  });

  it('leaves a document with no block alone', () => {
    expect(showMarkdownPlace([], { block: 1, progress: 0 })).toBeUndefined();
  });
});
