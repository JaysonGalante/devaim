import { randomUUID } from 'node:crypto';
import type { ConfluenceGateway } from '#main/confluence/application/ports.ts';
import type { GithubIssueGateway, TrelloCardGateway } from '#main/issues/application/ports.ts';
import type { Issue, Project, QuickPromptFile } from '#shared/contract';
import { UnreachableCaseError, UserFacingError } from '#shared/errors.ts';
import { readIssueReference } from '#shared/issue-reference.ts';
import { type PromptFilePage, formatPromptFilePage } from '../domain/prompt-file-page.ts';
import type { PromptFileSource } from '../domain/prompt-files.ts';
import type { PromptOperation } from '../domain/prompt-tools.ts';
import { type PromptTurnContext, describePromptSource } from './prompt-context.ts';

export interface PromptReads {
  files: {
    list(source: PromptFileSource, query: string, count: number): Promise<string[]>;
    search(source: PromptFileSource, query: string, count: number): Promise<string[]>;
    read(source: PromptFileSource, file: string): Promise<string>;
    readTicketCopy(directory: string): Promise<string | null>;
    history(source: PromptFileSource, file: string | null, count: number): Promise<string>;
  };
  github: Pick<GithubIssueGateway, 'fetchIssue'>;
  trello: Pick<TrelloCardGateway, 'fetchCard'>;
  confluence(): Pick<ConfluenceGateway, 'fetchPage'>;
}

const WRITTEN_URL = /(?:^|[\s<([{"'`])(https?:\/\/[^\s<>()\[\]{}"'`]+)/gi;
const MAX_TOOL_CHARS = 32_000;
const MAX_FILES = 80;
const MAX_COMMITS = 30;

export function findLinkedTickets(message: string): string[] {
  return [...message.matchAll(WRITTEN_URL)].map(([, address]) => (address ?? '').replace(/[.,;:!?]+$/, '')).filter(isTicketUrl);
}

function isTicketUrl(address: string): boolean {
  const url = URL.parse(address);
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return false;
  const hostname = url.hostname.replace(/^www\./, '');
  if (hostname === 'github.com') return /^\/[\w.-]+\/[\w.-]+\/issues\/[1-9]\d*\/?$/.test(url.pathname);
  return hostname === 'trello.com' && /^\/c\/[a-z\d]+(?:\/[^/]+)?\/?$/i.test(url.pathname);
}

export interface TurnReads {
  context: PromptTurnContext;
  linkedTickets: readonly string[];
  pages: Map<string, PromptFilePage>;
}

export async function readPromptInformation(
  dependencies: PromptReads,
  { context, linkedTickets, pages }: TurnReads,
  operation: PromptOperation,
  value: string,
  cite: (id: string, file: QuickPromptFile) => void,
): Promise<string> {
  switch (operation) {
    case 'ticket':
      return formatText(await readTicket(dependencies, context.project, linkedTickets, value));
    case 'confluence': {
      const pageId = context.project?.confluencePageId;
      if (!pageId || (value && value !== pageId)) throw new UserFacingError('errors.quickPrompts.attachForRead');
      const { title, storageBody, url } = await dependencies.confluence().fetchPage(pageId);
      return formatText(`${title}\n${url}\n${storageBody}`);
    }
    case 'list':
    case 'search':
      return formatRows(await dependencies.files[operation](requireFiles(context), value, MAX_FILES + 1), MAX_FILES);
    case 'file': {
      const content = await dependencies.files.read(requireFiles(context), value);
      const id = randomUUID();
      const file = { path: value, content, source: describePromptSource(context) ?? '' };
      cite(id, file);
      return formatPromptFilePage(pages, { id, file, offset: 0, line: 1 });
    }
    case 'continue': {
      const page = pages.get(value);
      if (!page) return 'This file page is unavailable. Read the file again in the current context.';
      return formatPromptFilePage(pages, page);
    }
    case 'history': {
      const history = await dependencies.files.history(requireFiles(context), value || null, MAX_COMMITS + 1);
      return formatRows(history.trimEnd().split('\n'), MAX_COMMITS);
    }
    default:
      throw new UnreachableCaseError(operation);
  }
}

// Tell the agent about an incomplete result before the content, even if its own output limit is smaller.
function formatText(content: string): string {
  if (content.length <= MAX_TOOL_CHARS) return content;
  const notice = 'Result truncated. Later content is omitted.\n';
  const end = MAX_TOOL_CHARS - notice.length;
  return notice + content.slice(0, content.codePointAt(end - 1)! > 0xffff ? end - 1 : end);
}

function formatRows(rows: string[], limit: number): string {
  const shown = rows.slice(0, limit).join('\n');
  if (rows.length <= limit && shown.length <= MAX_TOOL_CHARS) return shown;
  const notice = 'Results truncated. More matches are available.\n';
  const end = MAX_TOOL_CHARS - notice.length;
  // Never suggest a path cut in the middle as a file the agent can read.
  if (shown.length <= end) return notice + shown;
  const newline = shown.lastIndexOf('\n', end);
  return newline < 0 ? formatText(shown) : notice + shown.slice(0, newline);
}

function requireFiles({ files }: PromptTurnContext): PromptFileSource {
  if (!files) throw new UserFacingError('errors.quickPrompts.attachForRead');
  return files;
}

async function readTicket(
  { github, trello, files }: PromptReads,
  project: Project | null,
  linkedTickets: readonly string[],
  value: string,
): Promise<string> {
  if (!value && project && project.issue.source !== 'none') {
    const saved = await files.readTicketCopy(project.worktreePath);
    if (saved !== null) return saved;
    value = project.issue.url ?? '';
  }
  const reference = readIssueReference(findAllowedTicket(project, linkedTickets, value));
  if (!reference) throw new UserFacingError('errors.quickPrompts.attachForRead');
  if (reference.source === 'trello') return describeTicket(await trello.fetchCard(reference.cardId));
  if (!reference.repo || !Number.isSafeInteger(reference.number) || project?.disabledConnectors.includes('cli:gh')) {
    throw new UserFacingError('errors.quickPrompts.ticketUnavailable');
  }
  const issue = await github.fetchIssue(`github.com/${reference.repo}`, reference.number);
  const result = isTicketUrl(issue.url) ? readIssueReference(issue.url) : null;
  if (result?.source !== 'github' || result.repo?.toLowerCase() !== reference.repo.toLowerCase() || result.number !== reference.number) {
    throw new UserFacingError('errors.quickPrompts.ticketUnavailable');
  }
  return describeTicket(issue);
}

function findAllowedTicket(project: Project | null, linkedTickets: readonly string[], value: string): string {
  if (!value || !isTicketUrl(value)) return '';
  const target = readIssueReference(value);
  if (!target) return '';
  const expected = JSON.stringify(target);
  const allowed = [...linkedTickets, ...(project?.issue.url ? [project.issue.url] : [])];
  return allowed.find((url) => JSON.stringify(readIssueReference(url)) === expected) ?? '';
}

function describeTicket({ title, body, comments }: Issue): string {
  return [title, body, ...comments.map(({ author, body: comment }) => `${author}: ${comment}`)].join('\n\n');
}
