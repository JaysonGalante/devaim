import DOMPurify from 'dompurify';
import { type Tokens, marked } from 'marked';

const DEEPEST_HEADING_DEPTH = 6;

export interface MarkdownRenderOptions {
  // How many levels its headings go down, to sit under the heading of the screen: # becomes ## with 1. ###### stays.
  headingOffset?: number;
  // The address to load each image from, given its source in the Markdown. Null drops the image's source.
  resolveImageUrl?: (source: string) => string | null;
  // Has the window load a local image again when it differs, rather than show the one it holds for the same file.
  imageVersion?: number;
}

// GitHub-flavoured Markdown as nodes safe to put in the window: DOMPurify removes scripts, event handlers and
// javascript: links. Each table is put in a box that scrolls sideways, so a wide table does not widen the page.
export function renderMarkdownFragment(
  markdown: string,
  { headingOffset = 0, resolveImageUrl, imageVersion }: MarkdownRenderOptions = {},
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
  for (const image of fragment.querySelectorAll('img')) {
    if (resolveImageUrl) resolveImage(image, resolveImageUrl);
    if (imageVersion !== undefined && isLocalFile(image)) image.src = `${image.src}?version=${String(imageVersion)}`;
  }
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

function isLocalFile(image: HTMLImageElement): boolean {
  return image.src.startsWith('file:');
}

// Puts the new nodes in the element, but for those equal to the first and the last ones it holds. These stay, with the
// focus and the selection in them, and with their images loaded. An image whose version alone changed keeps its element
// too. It shows the old image until the new one is loaded, so the page does not jump.
export function replaceChangedNodes(element: HTMLElement, fragment: DocumentFragment): void {
  takeNewVersions(element, fragment);
  const oldNodes = [...element.childNodes];
  const newNodes = [...fragment.childNodes];
  const shortest = Math.min(oldNodes.length, newNodes.length);
  let start = 0;
  while (start < shortest && oldNodes[start]?.isEqualNode(newNodes[start] ?? null)) start += 1;
  let end = 0;
  while (end < shortest - start && oldNodes.at(-1 - end)?.isEqualNode(newNodes.at(-1 - end) ?? null)) end += 1;
  const firstKeptAfter = oldNodes[oldNodes.length - end] ?? null;
  for (const node of oldNodes.slice(start, oldNodes.length - end)) node.remove();
  for (const node of newNodes.slice(start, newNodes.length - end)) element.insertBefore(node, firstKeptAfter);
}

function takeNewVersions(element: HTMLElement, fragment: DocumentFragment): void {
  const newUrls = new Map([...fragment.querySelectorAll('img')].filter(isLocalFile).map((image) => [dropVersion(image.src), image.src]));
  for (const image of element.querySelectorAll('img')) {
    const newUrl = newUrls.get(dropVersion(image.src));
    if (newUrl !== undefined && newUrl !== image.src) image.src = newUrl;
  }
}

function dropVersion(url: string): string {
  return url.replace(/\?version=\d+$/, '');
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
