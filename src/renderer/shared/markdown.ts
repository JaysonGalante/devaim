import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { devaim } from './api.ts';

export function renderMarkdown(element: HTMLElement, markdown: string | null): void {
  element.innerHTML = DOMPurify.sanitize(marked.parse(markdown ?? '', { async: false, gfm: true }) as string);
}

export function routeLinksToBrowser(element: HTMLElement): void {
  element.addEventListener('click', (event) => {
    const link = (event.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null;
    if (!link) return;
    event.preventDefault();
    if (/^https?:/.test(link.href)) devaim.openExternal(link.href);
  });
}
