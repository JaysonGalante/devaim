// The path of the file whose diff shows, with its commit, without the language beside it.
export function readDiffPath(root: ParentNode): string | undefined {
  const header = root.querySelector('.diff-file');
  if (!header) return undefined;
  return [...header.children]
    .filter((part) => !part.classList.contains('pill'))
    .map((part) => part.textContent)
    .join('');
}
