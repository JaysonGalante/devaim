// Only the user guide has French pages. On an English-only page, such as a technical doc, the language switch leads
// to a French path that does not exist. The site sends the reader to the French home instead.

// The French home for a French path that has no page, or undefined when the path has one.
export function findFrenchFallback(path: string, base: string): string | undefined {
  const frenchRoot = `${base}fr/`;
  if (!path.startsWith(frenchRoot)) return undefined;
  const rest = path.slice(frenchRoot.length).replace(/[?#].*$/, '');
  if (rest === '' || rest === 'index' || rest === 'guide' || rest.startsWith('guide/')) return undefined;
  return frenchRoot;
}
