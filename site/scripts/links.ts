// Where a link or an image of a doc goes on the site. A link is read as GitHub reads it, from its file in the
// repository: the docs work the same on GitHub and on the site. A link that goes nowhere fails the build.
import { ASSET_PREFIX, BRANCH, GITHUB_URL, REPOSITORY } from './repository.ts';

export type ResolvedLink =
  // A web address, or an anchor of the same page: unchanged.
  | { kind: 'unchanged'; href: string }
  // Another page of the site, as VitePress reads it: '/technical/architecture.md#rules'.
  | { kind: 'page'; href: string }
  // A file of the repository that the site copies, such as an image: '/repo/docs/help/images/en/welcome.png'.
  | { kind: 'asset'; href: string }
  // A file, a folder or a page of the repository that the site does not show: on GitHub.
  | { kind: 'github'; href: string };

export interface RepositoryFiles {
  // The path of the page in the content of the site, for a file of the repository that is a page.
  findPage(repositoryPath: string): string | undefined;
  // Whether the site copies the file, as an image or a download.
  isAsset(repositoryPath: string): boolean;
  isFile(repositoryPath: string): boolean;
  isDirectory(repositoryPath: string): boolean;
  // The anchors of a Markdown file, as GitHub makes them; undefined for any other file.
  listAnchors(repositoryPath: string): string[] | undefined;
}

const SCHEME = /^[a-z][a-z\d+.-]*:/i;
const BLOB_PATH = `/${REPOSITORY}/blob/${BRANCH}/`;
// The pages of the repository on GitHub that a doc may link to, outside its files. The docs test allows the same.
const GITHUB_PAGES = ['releases', 'issues', 'pulls', 'actions'];

export function resolveLink(
  fromRepositoryPath: string,
  href: string,
  files: RepositoryFiles,
  { isImage = false }: { isImage?: boolean } = {},
): ResolvedLink {
  // A full address of a file of this repository, such as a box link of a diagram, must name a file that exists.
  const ownFile = new RegExp(`^${GITHUB_URL}/(?:blob|tree)/${BRANCH}/([^?#]*)(#.*)?$`).exec(href);
  if (ownFile) {
    const repositoryPath = decodeURIComponent(ownFile[1] ?? '').replace(/\/$/, '');
    if (!files.isFile(repositoryPath) && !files.isDirectory(repositoryPath)) {
      throw new Error(`${fromRepositoryPath}: the link "${href}" points to ${repositoryPath}, which does not exist.`);
    }
    const anchor = decodeURIComponent((ownFile[2] ?? '').slice(1));
    const anchors = files.listAnchors(repositoryPath);
    if (anchor !== '' && anchors !== undefined && !anchors.includes(anchor)) {
      throw new Error(`${fromRepositoryPath}: the link "${href}" points to ${repositoryPath}, which has no anchor #${anchor}.`);
    }
    return { kind: 'unchanged', href };
  }
  if (SCHEME.test(href) || href.startsWith('//')) return { kind: 'unchanged', href };
  // GitHub reads a path that starts with / from the root of the repository.
  const base = href.startsWith('/') ? `https://github.com${BLOB_PATH}` : `https://github.com${BLOB_PATH}${fromRepositoryPath}`;
  const url = new URL(href.startsWith('/') ? href.slice(1) : href, base);
  const isInRepository = url.pathname.startsWith(BLOB_PATH);
  const repositoryPath = isInRepository ? decodeURIComponent(url.pathname.slice(BLOB_PATH.length)).replace(/\/$/, '') : url.href;
  const fail = (reason: string) =>
    new Error(`${fromRepositoryPath}: the link "${href}" points to ${repositoryPath || 'the root'}, ${reason}.`);
  if (!isInRepository) {
    const page = url.pathname.slice(`/${REPOSITORY}/`.length).split('/')[0] ?? '';
    if (isImage || !url.pathname.startsWith(`/${REPOSITORY}/`) || !GITHUB_PAGES.includes(page)) {
      throw fail(`outside the repository, where only ${GITHUB_PAGES.join(', ')} are allowed`);
    }
    return { kind: 'github', href: url.href };
  }
  if (isImage) {
    if (!files.isAsset(repositoryPath)) throw fail('which is not a file of docs/ the site copies');
    return { kind: 'asset', href: `/${ASSET_PREFIX}/${repositoryPath}` };
  }
  const anchor = decodeURIComponent(url.hash.slice(1));
  const anchors = files.listAnchors(repositoryPath);
  if (anchor !== '' && anchors !== undefined && !anchors.includes(anchor)) throw fail(`which has no anchor #${anchor}`);
  if (href.startsWith('#')) return { kind: 'unchanged', href };
  const page = files.findPage(repositoryPath);
  if (page !== undefined) return { kind: 'page', href: `/${page}${url.hash}` };
  if (files.isFile(repositoryPath)) return { kind: 'github', href: `${GITHUB_URL}/blob/${BRANCH}/${repositoryPath}${url.hash}` };
  if (files.isDirectory(repositoryPath)) return { kind: 'github', href: `${GITHUB_URL}/tree/${BRANCH}/${repositoryPath}` };
  throw fail('which does not exist');
}

// The address of a file or a folder of the repository on GitHub.
export function buildGithubUrl(repositoryPath: string, isDirectory: boolean): string {
  return `${GITHUB_URL}/${isDirectory ? 'tree' : 'blob'}/${BRANCH}/${repositoryPath}`;
}
