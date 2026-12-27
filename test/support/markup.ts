export type Markup = string | { tag: string; attributes: Record<string, string>; children: Markup[] };

// The tags, the attributes and the texts of a node, to compare the markup of two screens: the comments Vue leaves and
// the empty texts are left out. normalize rewrites an attribute value, or drops the attribute when it returns null. A
// screen that draws nothing has no markup.
export function describeMarkup(
  node: Node | null,
  normalize: (name: string, value: string) => string | null = (_, value) => value,
): Markup | null {
  if (!node) return null;
  if (node.nodeType === Node.TEXT_NODE) return node.textContent === '' ? null : node.textContent;
  if (!(node instanceof Element)) return null;
  const attributes = [...node.attributes].flatMap(({ name, value }): Array<[string, string]> => {
    const normalized = normalize(name.toLowerCase(), value);
    return normalized === null ? [] : [[name.toLowerCase(), normalized]];
  });
  return {
    tag: node.tagName.toLowerCase(),
    attributes: Object.fromEntries(attributes.sort()),
    children: [...node.childNodes].map((child) => describeMarkup(child, normalize)).filter((child): child is Markup => child !== null),
  };
}

// The element that a piece of HTML writes, to compare a screen with the markup expected of it.
export function parseElement(html: string): Element {
  const template = document.createElement('template');
  template.innerHTML = html;
  const element = template.content.firstElementChild;
  if (!element) throw new Error('The HTML holds no element.');
  return element;
}

// Stands for the BaseRefreshButton of a screen in the markup expected of it: that button has its own tests. The
// comparison still tells where it is.
export const REFRESH_BUTTON_PLACE = '<button class="refresh-button"></button>';

// A copy of what a screen draws, with REFRESH_BUTTON_PLACE in place of its BaseRefreshButton.
export function cloneWithRefreshButtonPlace(screen: Element): Element {
  const clone = screen.cloneNode(true) as Element;
  for (const button of clone.querySelectorAll('.refresh-button')) button.outerHTML = REFRESH_BUTTON_PLACE;
  return clone;
}
