import DOMPurify from 'dompurify';
import { type Tokens, marked } from 'marked';

const DEEPEST_HEADING_DEPTH = 6;
// The HTML that Markdown can hold. Much of it comes from elsewhere, such as an issue or an agent that repeats a web page. So
// nothing here can cover or restyle the rest of the window, such as a style, a class, an open dialog or a drawing, nor look
// like a control of devaim.
const ALLOWED_TAGS = [
  ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'div', 'span', 'br', 'hr', 'blockquote', 'pre', 'figure', 'figcaption'],
  ...['ul', 'ol', 'li', 'dl', 'dt', 'dd', 'details', 'summary', 'input'],
  ...['table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'],
  ...['a', 'img', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ins', 'mark', 'small', 'sub', 'sup', 'q', 'cite', 'abbr'],
  ...['code', 'kbd', 'samp', 'tt', 'var', 'wbr', 'time', 'ruby', 'rp', 'rt'],
];
const ALLOWED_ATTRIBUTES = [
  ...['href', 'src', 'alt', 'title', 'width', 'height', 'align', 'valign', 'colspan', 'rowspan', 'span', 'scope'],
  ...['start', 'reversed', 'value', 'type', 'checked', 'disabled', 'open', 'datetime', 'dir', 'lang', 'class'],
];
// The only class that Markdown gives: the language of a block of code.
const LANGUAGE_CLASS = /^language-/;
const WEB_ADDRESS = /^https?:/i;

export interface MarkdownRenderOptions {
  // How many levels its headings go down, to sit under the heading of the screen: # becomes ## with 1. ###### stays.
  headingOffset?: number;
  // The address to load each image from, given its source in the Markdown. Null drops the image's source.
  resolveImageUrl?: (source: string) => string | null;
  // Has the window load a local image again when it differs, rather than show the one it holds for the same file.
  imageVersion?: number;
  // Gives a link in place of each image. An image loads by itself, and its address can carry what the user has on this computer.
  areImagesLinks?: boolean;
}

// GitHub-flavoured Markdown as nodes safe to put in the window: DOMPurify removes scripts, event handlers, javascript: links
// and all that is not in the lists above. Each table is put in a box that scrolls sideways, so a wide table does not widen the page.
export function renderMarkdownFragment(
  markdown: string,
  { headingOffset = 0, resolveImageUrl, imageVersion, areImagesLinks = false }: MarkdownRenderOptions = {},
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
    DOMPurify.sanitize(marked.parser(tokens, { gfm: true }), {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS,
      ALLOWED_ATTR: ALLOWED_ATTRIBUTES,
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
    }) ?? document.createDocumentFragment();
  for (const element of fragment.querySelectorAll('[class]')) keepLanguageClass(element);
  for (const input of fragment.querySelectorAll('input')) keepTaskMark(input);
  for (const table of fragment.querySelectorAll('table')) wrapTable(table);
  // The sources are resolved once sanitised: DOMPurify drops the file: addresses of the local images.
  for (const image of fragment.querySelectorAll('img')) {
    if (areImagesLinks) {
      replaceWithLink(image);
      continue;
    }
    if (resolveImageUrl) resolveImage(image, resolveImageUrl);
    if (imageVersion !== undefined && isLocalFile(image)) image.src = `${image.src}?version=${String(imageVersion)}`;
  }
  // The words of an image can be those of a link.
  for (const link of fragment.querySelectorAll('a')) tellAddress(link);
  return fragment;
}

function keepLanguageClass(element: Element): void {
  const kept = [...element.classList].filter((name) => LANGUAGE_CLASS.test(name));
  if (kept.length > 0) element.className = kept.join(' ');
  else element.removeAttribute('class');
}

// The box of a task in a list, which the user reads only.
function keepTaskMark(input: HTMLInputElement): void {
  if (input.type === 'checkbox') input.disabled = true;
  else input.remove();
}

// The words of a link can say anything, even another address: its title says where it goes.
function tellAddress(link: HTMLAnchorElement): void {
  link.removeAttribute('title');
  if (!WEB_ADDRESS.test(link.getAttribute('href') ?? '')) return;
  link.title = link.href;
  const claimed = URL.parse(/https?:\/\/\S+/i.exec(link.textContent)?.[0] ?? '');
  const place = ` (${link.host})`;
  if (claimed && claimed.host !== link.host && !link.textContent.endsWith(place)) link.append(place);
}

// An image that is in a link already, or that is not on the web, leaves its words. One held in the text has its whole content as
// its address.
function replaceWithLink(image: HTMLImageElement): void {
  const source = image.getAttribute('src') ?? '';
  const words = image.alt || (source.startsWith('data:') ? '[image]' : source);
  if (image.closest('a') || !WEB_ADDRESS.test(source)) {
    image.replaceWith(words);
    return;
  }
  const link = image.ownerDocument.createElement('a');
  link.href = source;
  link.textContent = image.alt ? `${words} (${link.host})` : words;
  image.replaceWith(link);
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
  keepUnfolded(element, fragment);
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

// What the user unfolded, or folded, stays so in the new nodes. Its line tells which one it is, or its place while that line changes.
function keepUnfolded(element: HTMLElement, fragment: DocumentFragment): void {
  const shown = [...element.querySelectorAll('details')];
  const drawn = [...fragment.querySelectorAll('details')];
  const left = new Set(shown);
  for (const [index, details] of drawn.entries()) {
    const samePlace = shown.length === drawn.length ? shown[index] : undefined;
    const last = [...left].find((one) => readSummary(one) === readSummary(details)) ?? samePlace;
    if (!last || !left.has(last)) continue;
    left.delete(last);
    details.open = last.open;
  }
}

function readSummary(details: HTMLDetailsElement): string {
  return details.querySelector('summary')?.textContent ?? '';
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
  return link instanceof HTMLAnchorElement && WEB_ADDRESS.test(link.getAttribute('href')?.trim() ?? '') ? link.href : null;
}
