// A place in a Markdown document: a block of it, by its rank, and how far into that block, from 0 to 1. The same place is
// found in the document to read and in the document to edit, whose blocks have other heights. It is near when one of them
// draws a block that the other does not, such as an HTML comment.
export interface MarkdownPlace {
  readonly block: number;
  readonly progress: number;
}

// The place at the top of the page that scrolls the blocks. Null while it is not scrolled.
export function readMarkdownPlace(blocks: readonly Element[]): MarkdownPlace | null {
  const page = findPage(blocks);
  if (!page || page.scrollTop === 0) return null;
  const { top } = page.getBoundingClientRect();
  const boxes = blocks.map((candidate) => candidate.getBoundingClientRect());
  const block = boxes.findIndex(({ bottom }) => bottom > top);
  const box = boxes[block];
  // The page is scrolled past the last block.
  if (!box) return { block: blocks.length - 1, progress: 1 };
  return { block, progress: Math.max(0, (top - box.top) / box.height) };
}

// Scrolls the page to have the place at its top, or as close as it can. Gives the block that it shows there.
export function showMarkdownPlace(blocks: readonly Element[], { block, progress }: MarkdownPlace): Element | undefined {
  const page = findPage(blocks);
  const shown = blocks[block] ?? blocks.at(-1);
  const box = shown?.getBoundingClientRect();
  if (page && box) page.scrollTop += box.top + box.height * progress - page.getBoundingClientRect().top;
  return shown;
}

function findPage(blocks: readonly Element[]): Element | null {
  let page = blocks[0]?.parentElement ?? null;
  while (page && !/auto|scroll/.test(getComputedStyle(page).overflowY)) page = page.parentElement;
  return page;
}
