import DOMPurify from 'dompurify';
import { type Tokens, marked } from 'marked';
import { devaim } from './api.ts';

const DEEPEST_HEADING_DEPTH = 6;

export function renderMarkdown(
  element: HTMLElement,
  markdown: string | null,
  { headingOffset = 0 }: { headingOffset?: number } = {},
): void {
  const tokens = marked.lexer(markdown ?? '', { gfm: true });
  marked.walkTokens(tokens, (token) => {
    if (token.type !== 'heading') return;
    const heading = token as Tokens.Heading;
    heading.depth = Math.min(heading.depth + headingOffset, DEEPEST_HEADING_DEPTH);
  });
  element.innerHTML = DOMPurify.sanitize(marked.parser(tokens, { gfm: true }));
}

export function routeLinksToBrowser(element: HTMLElement): void {
  element.addEventListener('click', (event) => {
    const link = (event.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null;
    if (!link) return;
    event.preventDefault();
    if (/^https?:/.test(link.href)) devaim.openExternal(link.href);
  });
}
