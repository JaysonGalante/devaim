import DOMPurify from 'dompurify';
import { type Tokens, marked } from 'marked';

const DEEPEST_HEADING_DEPTH = 6;

export interface MarkdownRenderOptions {
  // How many levels its headings go down, to sit under the heading of the screen: # becomes ## with 1. ###### stays.
  headingOffset?: number;
  // The address to load each image from, given its source in the Markdown. Null drops the image's source.
  resolveImageUrl?: (source: string) => string | null;
}

// GitHub-flavoured Markdown as nodes safe to put in the window: DOMPurify removes scripts, event handlers and
// javascript: links. Each table is put in a box that scrolls sideways, so a wide table does not widen the page.
export function renderMarkdownFragment(
  markdown: string,
  { headingOffset = 0, resolveImageUrl }: MarkdownRenderOptions = {},
): DocumentFragment {
  const tokens = marked.lexer(markdown, { gfm: true });
  // walkTokens returns what the callback returns for each token: nothing here.
  void marked.walkTokens(tokens, (token) => {
    if (token.type !== 'heading') return;
    const heading = token as Tokens.Heading;
    heading.depth = Math.min(heading.depth + headingOffset, DEEPEST_HEADING_DEPTH);
  });
  // DOMPurify returns null when the window cannot parse the HTML: nothing is shown then.
  const fragment =
    DOMPurify.sanitize(marked.parser(tokens, { gfm: true }), { RETURN_DOM_FRAGMENT: true }) ?? document.createDocumentFragment();
  for (const table of fragment.querySelectorAll('table')) wrapTable(table);
  // The sources are resolved once sanitised: DOMPurify drops the file: addresses of the local images.
  if (resolveImageUrl) for (const image of fragment.querySelectorAll('img')) resolveImage(image, resolveImageUrl);
  return fragment;
}

function wrapTable(table: HTMLTableElement): void {
  const wrapper = table.ownerDocument.createElement('div');
  wrapper.className = 'markdown-table-scroll';
  table.replaceWith(wrapper);
  wrapper.append(table);
}

function resolveImage(image: HTMLImageElement, resolveImageUrl: (source: string) => string | null): void {
  const url = resolveImageUrl(image.getAttribute('src') ?? '');
  if (url === null) image.removeAttribute('src');
  else image.src = url;
}

// A click in Markdown that the window shows: the window never follows a link, an SVG one included. Returns the address
// of a web link, for the browser to open, or null. A relative link is not one, whatever the address of the window: in
// development, the window is served over http.
export function interceptLinkClick(event: MouseEvent): string | null {
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (!link) return null;
  event.preventDefault();
  return link instanceof HTMLAnchorElement && /^https?:/i.test(link.getAttribute('href')?.trim() ?? '') ? link.href : null;
}
