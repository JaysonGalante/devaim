export type Markup = string | { tag: string; attributes: Record<string, string>; children: Markup[] };

// The tags, the attributes and the texts of a node, to compare the markup of two screens: the comments Vue leaves and
// the empty texts are left out. normalize rewrites an attribute value, or drops the attribute when it returns null.
export function describeMarkup(node: Node, normalize: (name: string, value: string) => string | null = (_, value) => value): Markup | null {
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

// Stands for the BaseRefreshButton of a screen in a comparison with the markup of the old window: that button took the
// place of an old one (#327), and has its own tests. The comparison still tells where it is.
export const REFRESH_BUTTON_PLACE = '<button class="refresh-button"></button>';

// A copy of what a screen draws, with REFRESH_BUTTON_PLACE in place of its BaseRefreshButton.
export function cloneWithRefreshButtonPlace(screen: Element): Element {
  const clone = screen.cloneNode(true) as Element;
  for (const button of clone.querySelectorAll('.refresh-button')) button.outerHTML = REFRESH_BUTTON_PLACE;
  return clone;
}
