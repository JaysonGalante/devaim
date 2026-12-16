import type { Issue } from '#shared/contract';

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

export interface IssueImageDownload {
  url: string;
  fileName: string;
  relativePath: string;
}

export function buildIssueMarkdown(issue: Issue): string {
  const lines = [`# ${issue.title}`, '', ...buildFactLines(issue), issue.body.trim() || '_No description._'];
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

export function collectTrelloImageDownloads(issue: Issue): IssueImageDownload[] {
  if (issue.source !== 'trello') return [];
  const downloads: IssueImageDownload[] = [];
  const seenUrls = new Set<string>();
  const usedNames = new Set<string>();

  const register = (url: string, preferredName: string, mimeType = '') => {
    if (!/^https?:\/\//i.test(url) || seenUrls.has(url)) return;
    seenUrls.add(url);
    const fileName = allocateUniqueFileName(preferredName, url, mimeType, usedNames);
    downloads.push({ url, fileName, relativePath: `${ISSUE_MEDIA_DIR}/${encodeMarkdownPathSegment(fileName)}` });
  };

  for (const attachment of issue.attachments ?? []) {
    if (attachment.isImage) register(attachment.url, attachment.name, attachment.mimeType);
  }
  const attachmentUrls = new Set((issue.attachments ?? []).map((attachment) => attachment.url));
  for (const markdown of [issue.body, ...issue.comments.map((comment) => comment.body)]) {
    for (const url of extractInlineImageUrls(markdown)) {
      if (attachmentUrls.has(url) || isTrelloAttachmentUrl(url)) {
        register(url, extractUrlFileName(url));
      }
    }
  }
  return downloads;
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

function buildFactLines(issue: Issue): string[] {
  const facts = [];
  if (issue.source !== 'none') facts.push(`Source: ${issue.url}`);
  if (issue.labels.length > 0) facts.push(`Labels: ${issue.labels.join(', ')}`);
  return facts.length > 0 ? [...facts, ''] : [];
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
