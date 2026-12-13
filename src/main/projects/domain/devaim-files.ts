export const DEVAIM_DIR = '.devaim';
export const DEVAIM_EXCLUDE_PATTERN = `/${DEVAIM_DIR}/`;

const WATCHED_FILES = ['issue.md', 'brief.md', 'decisions.md', 'investigation.md', 'investigation-status.json', 'dri-status.json'];
const WATCHED_PATTERNS = [/^reviews\/[a-z-]+\.md$/, /^confluence\/pages\/\d+\.md$/];
const EDITABLE_FILES = ['investigation.md'];
const EDITABLE_PATTERNS = [/^confluence\/pages\/\d+\.md$/];

export function isWatchedDevaimFile(relativePath: string): boolean {
  return WATCHED_FILES.includes(relativePath) || WATCHED_PATTERNS.some((pattern) => pattern.test(relativePath));
}

export function assertReadableByUser(relativePath: string): void {
  if (!isWatchedDevaimFile(relativePath)) throw new Error(`The app cannot read ${relativePath}.`);
}

export function assertEditableByUser(relativePath: string): void {
  const isEditable = EDITABLE_FILES.includes(relativePath) || EDITABLE_PATTERNS.some((pattern) => pattern.test(relativePath));
  if (!isEditable) throw new Error(`The app cannot edit ${relativePath}.`);
}
