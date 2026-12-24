import { interceptLinkClick, renderMarkdownFragment } from './widgets/markdown-render.ts';
import { windowData } from './window-data.ts';

export function renderMarkdown(element: HTMLElement, markdown: string | null): void {
  element.replaceChildren(renderMarkdownFragment(markdown ?? ''));
}

export function routeLinksToBrowser(element: HTMLElement): void {
  element.addEventListener('click', (event) => {
    const url = interceptLinkClick(event);
    if (url) windowData().desktop.openExternal(url);
  });
}
