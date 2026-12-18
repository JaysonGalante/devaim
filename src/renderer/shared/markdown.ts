import { interceptLinkClick, renderMarkdownFragment } from './widgets/markdown-render.ts';
import { windowData } from './window-data.ts';

export function renderMarkdown(
  element: HTMLElement,
  markdown: string | null,
  { headingOffset = 0 }: { headingOffset?: number } = {},
): void {
  element.replaceChildren(renderMarkdownFragment(markdown ?? '', { headingOffset }));
}

export function routeLinksToBrowser(element: HTMLElement): void {
  element.addEventListener('click', (event) => {
    const url = interceptLinkClick(event);
    if (url) windowData().desktop.openExternal(url);
  });
}
