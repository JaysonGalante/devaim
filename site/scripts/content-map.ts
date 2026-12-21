// Which file of the repository becomes which page of the site, and in which order the menus list them.
import { toPlainText } from './roadmap.ts';

export type Language = 'en' | 'fr';
export const LANGUAGES: readonly Language[] = ['en', 'fr'];

// The help index: the site writes its own guide index from it, in each language.
export const HELP_INDEX = 'docs/help/README.md';
export const DOCS_INDEX = 'docs/index.md';
export const ROADMAP = 'ROADMAP.md';

const HELP_PAGE = /^docs\/help\/(en|fr)\/([\w-]+)\.md$/;
const TECHNICAL_GROUPS: Record<string, string> = { '': 'Overview', window: 'The window', workflows: 'Workflows' };

// The path of the page in the content of the site, or undefined for a file the site does not show.
export function mapRepositoryFile(repositoryPath: string): string | undefined {
  if (repositoryPath === HELP_INDEX) return 'guide/index.md';
  const help = HELP_PAGE.exec(repositoryPath);
  if (help) return `${help[1] === 'fr' ? 'fr/' : ''}guide/${help[2] ?? ''}.md`;
  if (repositoryPath.startsWith('docs/help/')) return undefined;
  if (repositoryPath.startsWith('docs/') && repositoryPath.endsWith('.md')) return `technical/${repositoryPath.slice('docs/'.length)}`;
  if (repositoryPath === ROADMAP) return 'roadmap.md';
  return undefined;
}

// The pages of the help in one language, in the order of the help index.
export function listGuidePages(helpIndex: string, language: Language): string[] {
  return [...new Set([...helpIndex.matchAll(new RegExp(`\\]\\(${language}/([\\w-]+)\\.md\\)`, 'g'))].map((match) => match[1] ?? ''))];
}

// The docs of docs/, in the order in which the map of the docs first links to them; the others after, by name.
export function orderTechnicalDocs(docsIndex: string, repositoryPaths: readonly string[]): string[] {
  const linked = [...docsIndex.matchAll(/\]\(([\w/.-]+\.md)(?:#[^)]*)?\)/g)].map((match) => `docs/${match[1] ?? ''}`);
  const rank = (repositoryPath: string) => {
    if (repositoryPath === DOCS_INDEX) return -1;
    const index = linked.indexOf(repositoryPath);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return [...repositoryPaths].sort((first, second) => rank(first) - rank(second) || first.localeCompare(second));
}

// The menu group of a doc of docs/, from its folder.
export function findTechnicalGroup(repositoryPath: string): string {
  const folder = repositoryPath.slice('docs/'.length).split('/').slice(0, -1).join('/');
  return TECHNICAL_GROUPS[folder] ?? folder.charAt(0).toUpperCase() + folder.slice(1);
}

// The title of a page: its first heading, as text.
export function readTitle(markdown: string, fallback: string): string {
  const heading = /^# (.+)$/m.exec(markdown)?.[1];
  return heading === undefined ? fallback : toPlainText(heading);
}
