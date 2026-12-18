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
