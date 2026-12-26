import type { AssignedItem, Issue, IssueAttachment, IssueFacts } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

export const TRELLO_API_URL = 'https://api.trello.com/1';
const COMMENTS_PAGE_SIZE = 1000;
const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp)(?:[?#]|$)/i;
const TRELLO_HOST = /(?:^|\.)trello\.com$/i;

export interface TrelloCredentials {
  apiKey: string;
  token: string | null;
}

interface TrelloAttachment {
  id: string;
  name: string;
  url: string;
  mimeType?: string;
}

interface TrelloCard {
  name: string;
  desc: string;
  url: string;
  labels: Array<{ name: string }>;
  due?: string | null;
  dueComplete?: boolean;
  list?: { name: string } | null;
  members?: Array<{ fullName: string }>;
  checklists: Array<{ name: string; checkItems: Array<{ name: string; state: 'complete' | 'incomplete' }> }>;
  actions: TrelloComment[];
  attachments?: TrelloAttachment[];
}

interface TrelloComment {
  id: string;
  memberCreator?: { fullName: string };
  date: string;
  data: { text: string };
}

interface TrelloMemberCard {
  name: string;
  shortUrl: string;
  idBoard: string;
  labels: TrelloCard['labels'];
  dateLastActivity: string;
}

export function createTrelloClient(getCredentials: () => TrelloCredentials, apiUrl = TRELLO_API_URL) {
  const apiOrigin = new URL(apiUrl).origin;

  function requireCredentials(): { apiKey: string; token: string } {
    const { apiKey, token } = getCredentials();
    if (!apiKey || !token) throw new UserFacingError('errors.trello.notConfigured');
    return { apiKey, token };
  }

  async function fetchJson<Result>(path: string, params: Record<string, string> = {}): Promise<Result> {
    const { apiKey, token } = requireCredentials();
    const response = await fetch(`${apiUrl}${path}?${new URLSearchParams({ key: apiKey, token, ...params })}`);
    if (!response.ok) {
      throw new UserFacingError('errors.trello.httpError', {
        status: response.status,
        message: (await response.text()).slice(0, 200),
      });
    }
    return (await response.json()) as Result;
  }

  // Trello gives at most 1000 comments a call, the latest first: a full page asks for the ones before its oldest. A
  // page that brings no new comment ends the reading, so that an answer ignoring `before` cannot loop.
  async function fetchEveryComment(cardPath: string, firstPage: TrelloComment[]): Promise<TrelloComment[]> {
    const comments = [...firstPage];
    const seenIds = new Set(firstPage.map((comment) => comment.id));
    let page = firstPage;
    while (page.length === COMMENTS_PAGE_SIZE) {
      const before = page.at(-1)?.id;
      if (!before) break;
      page = await fetchJson<TrelloComment[]>(`${cardPath}/actions`, { filter: 'commentCard', limit: String(COMMENTS_PAGE_SIZE), before });
      const newComments = page.filter((comment) => !seenIds.has(comment.id));
      if (newComments.length === 0) break;
      for (const comment of newComments) seenIds.add(comment.id);
      comments.push(...newComments);
    }
    return comments;
  }

  return {
    async fetchCard(cardId: string): Promise<Issue> {
      const cardPath = `/cards/${encodeURIComponent(cardId)}`;
      const card = await fetchJson<TrelloCard>(cardPath, {
        fields: 'name,desc,url,labels,due,dueComplete',
        list: 'true',
        list_fields: 'name',
        members: 'true',
        member_fields: 'fullName',
        checklists: 'all',
        actions: 'commentCard',
        actions_limit: String(COMMENTS_PAGE_SIZE),
        attachments: 'true',
        attachment_fields: 'id,name,url,mimeType',
      });
      const comments = await fetchEveryComment(cardPath, card.actions);
      const attachments = (card.attachments ?? []).map(toIssueAttachment);
      return {
        source: 'trello',
        key: `trello:${cardId}`,
        number: null,
        title: card.name,
        url: card.url,
        labels: listLabelNames(card),
        body: [card.desc, ...card.checklists.map(buildChecklistMarkdown)].filter(Boolean).join('\n\n'),
        comments: comments
          .map((action) => ({ author: action.memberCreator?.fullName ?? 'unknown', createdAt: action.date, body: action.data.text }))
          .reverse(),
        ...(attachments.length > 0 ? { attachments } : {}),
        facts: buildCardFacts(card),
      };
    },

    async downloadAttachment(url: string): Promise<Buffer> {
      const { apiKey, token } = requireCredentials();
      const target = normalizeTrelloDownloadUrl(new URL(url), apiUrl);
      if (target.protocol !== 'https:' && target.protocol !== 'http:') {
        throw new Error(`Unsupported Trello attachment protocol ${target.protocol}`);
      }
      const isTrustedTrelloHost = (target.protocol === 'https:' && TRELLO_HOST.test(target.hostname)) || target.origin === apiOrigin;
      const response = await fetch(target.toString(), {
        headers: isTrustedTrelloHost ? { Authorization: `OAuth oauth_consumer_key="${apiKey}", oauth_token="${token}"` } : {},
      });
      if (!response.ok) {
        throw new UserFacingError('errors.trello.httpError', {
          status: response.status,
          message: (await response.text()).slice(0, 200),
        });
      }
      return Buffer.from(await response.arrayBuffer());
    },

    async fetchAssignedCards(limit: number): Promise<AssignedItem[]> {
      const [cards, boards] = await Promise.all([
        fetchJson<TrelloMemberCard[]>('/members/me/cards', { filter: 'open', fields: 'name,shortUrl,idBoard,labels,dateLastActivity' }),
        fetchJson<Array<{ id: string; name: string }>>('/members/me/boards', { fields: 'name' }),
      ]);
      const boardNames = new Map(boards.map((board) => [board.id, board.name]));
      return cards
        .sort((first, second) => second.dateLastActivity.localeCompare(first.dateLastActivity))
        .slice(0, limit)
        .map((card) => ({
          reference: card.shortUrl,
          title: card.name,
          context: boardNames.get(card.idBoard) ?? 'Trello',
          labels: listLabelNames(card),
          updatedAt: card.dateLastActivity,
        }));
    },

    async fetchMemberName(): Promise<string> {
      const member = await fetchJson<{ fullName: string; username: string }>('/members/me', { fields: 'fullName,username' });
      return `${member.fullName} (@${member.username})`;
    },
  };
}

function normalizeTrelloDownloadUrl(target: URL, apiUrl: string): URL {
  if (
    apiUrl === TRELLO_API_URL &&
    target.protocol === 'https:' &&
    (target.hostname === 'trello.com' || target.hostname === 'www.trello.com') &&
    target.pathname.startsWith('/1/cards/')
  ) {
    const rewritten = new URL(target.toString());
    rewritten.hostname = 'api.trello.com';
    return rewritten;
  }
  return target;
}

// A label of Trello can be a color alone, with no name.
function listLabelNames({ labels }: Pick<TrelloCard, 'labels'>): string[] {
  return labels.map((label) => label.name).filter(Boolean);
}

function buildCardFacts({ list, members = [], due, dueComplete = false }: TrelloCard): IssueFacts {
  const memberNames = members.map((member) => member.fullName).filter(Boolean);
  return {
    ...(list?.name && { list: list.name }),
    ...(memberNames.length > 0 && { members: memberNames }),
    ...(due && { due: { at: due, isDone: dueComplete } }),
  };
}

function toIssueAttachment(attachment: TrelloAttachment): IssueAttachment {
  const mimeType = attachment.mimeType ?? '';
  const isImage =
    mimeType.toLowerCase().startsWith('image/') || IMAGE_EXTENSION.test(attachment.name) || IMAGE_EXTENSION.test(attachment.url);
  return { id: attachment.id, name: attachment.name, url: attachment.url, mimeType, isImage };
}

function buildChecklistMarkdown(checklist: TrelloCard['checklists'][number]): string {
  const items = checklist.checkItems.map((item) => `- [${item.state === 'complete' ? 'x' : ' '}] ${item.name}`);
  return [`### ${checklist.name}`, ...items].join('\n');
}
