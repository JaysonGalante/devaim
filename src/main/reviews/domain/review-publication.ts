import { marked } from 'marked';
import { parseIssueReference } from '#main/issues/domain/issue-reference.ts';
import type { Project, PublishedComment } from '#shared/contract';
import { FUNCTIONAL_REVIEW_ID } from '#shared/review-report.ts';

export const REVIEWS_BRANCH = 'devaim-reviews';
export const REPORT_FILE = `reviews/${FUNCTIONAL_REVIEW_ID}.md`;
export const PUBLISHED_COMMENT_FILE = `reviews/${FUNCTIONAL_REVIEW_ID}.published.json`;

const CONTENT_HASH_LENGTH = 12;
const UNSAFE_FILE_NAME_CHARACTERS = /[^\w.-]+/g;
const GITHUB_URL_PREFIX = 'https://github.com/';
const WEB_IMAGE = /^https?:\/\//i;
const RENDERED_IMAGE_SOURCE = /<img\b[^>]*?\ssrc\s*=\s*(["'])(.*?)\1/gi;

export interface IssueTarget {
  repo: string;
  issueNumber: number;
}

export function buildIssueTarget(project: Project): IssueTarget | null {
  if (project.issue.source !== 'github') return null;
  const reference = parseIssueReference(project.issue.url, null);
  return reference.source === 'github' ? { repo: reference.repo, issueNumber: reference.number } : null;
}

export function buildRemoteImagePath({
  issueNumber,
  imagePath,
  contentHash,
}: {
  issueNumber: number;
  imagePath: string;
  contentHash: string;
}): string {
  const fileName = (imagePath.split('/').pop() ?? imagePath).replace(UNSAFE_FILE_NAME_CHARACTERS, '-');
  return `reviews/${issueNumber}/${contentHash.slice(0, CONTENT_HASH_LENGTH)}-${fileName}`;
}

export function buildImageCommitMessage({ issueNumber, imagePath }: { issueNumber: number; imagePath: string }): string {
  return `docs: add the screenshot ${imagePath} of the functional review of issue ${issueNumber} [skip ci]`;
}

export function buildRawImageUrl(repo: string, remotePath: string): string {
  return `${GITHUB_URL_PREFIX}${repo}/blob/${REVIEWS_BRANCH}/${remotePath}?raw=true`;
}

export function listUnpublishableImages(markdown: string): string[] {
  const html = marked.parse(markdown, { async: false, gfm: true }) as string;
  const sources = [...html.matchAll(RENDERED_IMAGE_SOURCE)].map(([, , source = '']) => source);
  return [...new Set(sources.filter((source) => !WEB_IMAGE.test(source)))];
}

export function parsePublishedComment(content: string | null, { repo, issueNumber }: IssueTarget): PublishedComment | null {
  if (content === null) return null;
  try {
    const { id, url, publishedAt } = JSON.parse(content) as Partial<PublishedComment>;
    const isCommentOfIssue = typeof id === 'number' && url === `${GITHUB_URL_PREFIX}${repo}/issues/${issueNumber}#issuecomment-${id}`;
    return isCommentOfIssue && typeof url === 'string' && typeof publishedAt === 'string' ? { id, url, publishedAt } : null;
  } catch {
    return null;
  }
}
