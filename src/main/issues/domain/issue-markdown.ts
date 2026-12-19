import type { Issue, IssueFacts, IssueRelations, RelatedIssue, RelatedIssueList } from '#shared/contract';

const ISSUE_MEDIA_DIR = 'issue-media';
const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp)$/i;
const MARKDOWN_IMAGE_URL = /!\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^\s)]+))/g;
const HTML_IMAGE_SRC = /<img\b[^>]*?\ssrc\s*=\s*(["'])(.*?)\1/gi;
const TRELLO_HOST = /(?:^|\.)trello\.com$/i;
const MIME_EXTENSIONS: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
};

const GITHUB_ASSET_PATH = /^\/(?:user-attachments|[\w.-]+\/[\w.-]+)\/assets\//;
const GITHUB_CONTENT_HOST = /\.githubusercontent\.com$/;

// An image to download: mimeType is what the source declares, empty when only the download tells.
export interface IssueImage {
  url: string;
  name: string;
  mimeType: string;
}

export interface IssueMediaFile {
  fileName: string;
  relativePath: string;
}

export function buildIssueMarkdown(issue: Issue): string {
  const lines = [
    `# ${issue.title}`,
    '',
    ...buildFactLines(issue),
    issue.body.trim() || '_No description._',
    ...buildRelationLines(issue.relations),
  ];
  const unembeddedAttachments = (issue.attachments ?? []).filter((attachment) => !isAlreadyReferenced(issue, attachment.url));
  if (unembeddedAttachments.length > 0) {
    lines.push('', '## Attachments');
    for (const attachment of unembeddedAttachments) {
      if (attachment.isImage) lines.push('', `![${escapeAltText(attachment.name)}](${attachment.url})`);
      else lines.push('', `- [${attachment.name}](${attachment.url})`);
    }
  }
  if (issue.comments.length > 0) lines.push('', '## Comments');
  for (const comment of issue.comments) {
    lines.push('', `**${comment.author}**, ${comment.createdAt}:`, '', comment.body.trim());
  }
  return `${lines.join('\n')}\n`;
}

// The images of the issue that its source hosts, which the agent cannot open without the source's credentials: the
// image attachments and the inline images of a Trello card, the inline images that GitHub hosts. Images on other
// hosts stay links.
export function collectIssueImages(issue: Issue): IssueImage[] {
  const images: IssueImage[] = [];
  const seenUrls = new Set<string>();
  const register = (url: string, name: string, mimeType = '') => {
    if (!/^https?:\/\//i.test(url) || seenUrls.has(url)) return;
    seenUrls.add(url);
    images.push({ url, name, mimeType });
  };

  if (issue.source === 'trello') {
    for (const attachment of issue.attachments ?? []) {
      if (attachment.isImage) register(attachment.url, attachment.name, attachment.mimeType);
    }
  }
  const attachmentUrls = new Set((issue.attachments ?? []).map((attachment) => attachment.url));
  const isHostedBySource = (url: string) =>
    issue.source === 'trello' ? attachmentUrls.has(url) || isTrelloAttachmentUrl(url) : issue.source === 'github' && isGithubImageUrl(url);
  for (const markdown of [issue.body, ...issue.comments.map((comment) => comment.body)]) {
    for (const url of extractInlineImageUrls(markdown)) {
      if (isHostedBySource(url)) register(url, extractUrlFileName(url));
    }
  }
  return images;
}

// Names each image of an issue once its download said its type, as a GitHub image URL has no extension, and the
// Issue tab shows a local image only when its file name ends with one.
export function createIssueMediaNamer(): (image: IssueImage) => IssueMediaFile {
  const usedNames = new Set<string>();
  return ({ url, name, mimeType }) => {
    const fileName = allocateUniqueFileName(name, url, mimeType, usedNames);
    return { fileName, relativePath: `${ISSUE_MEDIA_DIR}/${encodeMarkdownPathSegment(fileName)}` };
  };
}

function isGithubImageUrl(rawUrl: string): boolean {
  try {
    const { protocol, host, hostname, pathname } = new URL(rawUrl);
    if (protocol !== 'https:') return false;
    return (host === 'github.com' && GITHUB_ASSET_PATH.test(pathname)) || GITHUB_CONTENT_HOST.test(hostname);
  } catch {
    return false;
  }
}

export function localizeIssueMedia(issue: Issue, localPathsByUrl: ReadonlyMap<string, string>): Issue {
  if (localPathsByUrl.size === 0) return issue;
  const orderedEntries = [...localPathsByUrl.entries()].sort(([first], [second]) => second.length - first.length);
  const replaceUrls = (value: string) => {
    let result = value;
    for (const [remoteUrl, localPath] of orderedEntries) {
      result = result.replaceAll(remoteUrl, localPath);
    }
    return result;
  };
  return {
    ...issue,
    body: replaceUrls(issue.body),
    comments: issue.comments.map((comment) => ({ ...comment, body: replaceUrls(comment.body) })),
    ...(issue.attachments
      ? {
          attachments: issue.attachments.map((attachment) => ({
            ...attachment,
            url: localPathsByUrl.get(attachment.url) ?? attachment.url,
          })),
        }
      : {}),
  };
}

// One fact per list item: the Issue tab joins lines that follow each other into one paragraph. A description that
// starts with a "- " list would go on with the list of facts: an empty comment, which the Issue tab hides, ends it.
function buildFactLines({ source, url, labels, body, facts = {} }: Issue): string[] {
  const values: Array<[label: string, value: string | undefined]> = [
    ['Source', source === 'none' ? undefined : url],
    ['Type', facts.type],
    ['State', formatState(facts)],
    ['List', facts.list],
    ['Author', facts.author],
    ['Assignees', formatList(facts.assignees)],
    ['Members', formatList(facts.members)],
    ['Milestone', facts.milestone],
    ['Due', facts.due && (facts.due.isDone ? `${facts.due.at} (done)` : facts.due.at)],
    ['Labels', formatList(labels)],
    ['Created', facts.createdAt],
    ['Updated', facts.updatedAt],
  ];
  const items = values.flatMap(([label, value]) => (value ? [`- ${label}: ${value}`] : []));
  const lines = items.length > 0 && /^-(?:\s|$)/.test(body.trim()) ? [...items, '', '<!-- -->'] : items;
  return lines.length > 0 ? [...lines, ''] : [];
}

function buildRelationLines(relations: IssueRelations | undefined): string[] {
  if (!relations) return [];
  const { needsNewerGh, readError, parent, subIssues, blockedBy, blocking, pullRequests } = relations;
  const closedCount = subIssues.issues.filter((issue) => issue.state === 'closed').length;
  const sections = [
    ...(needsNewerGh
      ? ['', '_devaim needs gh 2.94 or later to read the type, the parent, the sub-issues and the blocked-by and blocking issues._']
      : []),
    ...(readError ? ['', `_gh could not read the facts and the relations of the issue. It answered:_ \`${readError}\``] : []),
    ...(parent ? ['', `- Parent: ${formatRelatedIssue(parent)}`] : []),
    ...buildRelatedIssueSection('Sub-issues', subIssues, `${closedCount} of ${subIssues.totalCount} closed`),
    ...buildRelatedIssueSection('Blocked by', blockedBy),
    ...buildRelatedIssueSection('Blocking', blocking),
    ...(pullRequests.length > 0
      ? ['', '### Linked pull requests', '', ...pullRequests.map(({ reference, url }) => `- [${escapeLinkText(reference)}](${url})`)]
      : []),
  ];
  return sections.length > 0 ? ['', '## Relations', ...sections] : [];
}

// A list that the source cut says how many it shows, so that the agent does not take it for the whole list.
function buildRelatedIssueSection(title: string, { issues, totalCount }: RelatedIssueList, count?: string): string[] {
  if (totalCount === 0) return [];
  const isCut = issues.length < totalCount;
  const detail = isCut ? `showing ${issues.length} of ${totalCount}` : count;
  return ['', detail ? `### ${title} (${detail})` : `### ${title}`, '', ...issues.map((issue) => `- ${formatRelatedIssue(issue)}`)];
}

// The title links to the issue, so that each takes one line in the Issue tab, and the agent still reads the URL.
function formatRelatedIssue({ number, title, state, url }: RelatedIssue): string {
  return `[#${number} ${escapeLinkText(title)}](${url}) (${state})`;
}

function escapeLinkText(value: string): string {
  return value.replace(/[\\[\]]/g, '\\$&');
}

function formatState({ state, closedReason }: IssueFacts): string | undefined {
  if (!state) return undefined;
  const name = state === 'closed' ? 'Closed' : 'Open';
  return closedReason ? `${name} (${closedReason})` : name;
}

function formatList(values: string[] | undefined): string | undefined {
  return values && values.length > 0 ? values.join(', ') : undefined;
}

function isAlreadyReferenced(issue: Issue, url: string): boolean {
  const inlineUrls = [issue.body, ...issue.comments.map((comment) => comment.body)].flatMap(extractInlineImageUrls);
  return inlineUrls.includes(url);
}

function extractInlineImageUrls(markdown: string): string[] {
  const urls: string[] = [];
  for (const match of markdown.matchAll(MARKDOWN_IMAGE_URL)) {
    const url = (match[1] ?? match[2] ?? '').trim();
    if (url) urls.push(url);
  }
  for (const match of markdown.matchAll(HTML_IMAGE_SRC)) {
    const url = (match[2] ?? '').trim();
    if (url) urls.push(url);
  }
  return urls;
}

function isTrelloAttachmentUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return TRELLO_HOST.test(parsed.hostname) || /\/cards\/[^/]+\/attachments\//i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function extractUrlFileName(rawUrl: string): string {
  try {
    const pathname = new URL(rawUrl).pathname;
    const lastSegment = pathname.split('/').filter(Boolean).at(-1) ?? 'image';
    return decodeURIComponent(lastSegment);
  } catch {
    return 'image';
  }
}

function allocateUniqueFileName(preferredName: string, url: string, mimeType: string, usedNames: Set<string>): string {
  const cleaned = sanitizeFileName(preferredName) || sanitizeFileName(extractUrlFileName(url)) || 'image';
  const baseWithExtension = ensureImageExtension(cleaned, mimeType);
  const dotIndex = baseWithExtension.lastIndexOf('.');
  const stem = dotIndex > 0 ? baseWithExtension.slice(0, dotIndex) : baseWithExtension;
  const extension = dotIndex > 0 ? baseWithExtension.slice(dotIndex) : '.png';
  let candidate = `${stem}${extension}`;
  let suffix = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${stem}-${suffix}${extension}`;
    suffix += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[/\\\u0000-\u001f]+/g, '-')
    .replace(/\.{2,}/g, '-')
    .replace(/^[.-]+/, '')
    .trim();
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : '';
}

function encodeMarkdownPathSegment(segment: string): string {
  return encodeURIComponent(segment).replaceAll('(', '%28').replaceAll(')', '%29');
}

function ensureImageExtension(fileName: string, mimeType: string): string {
  if (IMAGE_EXTENSION.test(fileName)) return fileName;
  const normalizedMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  const extension = MIME_EXTENSIONS[normalizedMime] ?? '.png';
  return `${fileName}${extension}`;
}

function escapeAltText(value: string): string {
  return value.replaceAll('[', '\\[').replaceAll(']', '\\]').replace(/\s+/g, ' ').trim();
}
