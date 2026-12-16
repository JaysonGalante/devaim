import type { AssignedItem, Issue, IssueAttachment } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

export const TRELLO_API_URL = 'https://api.trello.com/1';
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
  checklists: Array<{ name: string; checkItems: Array<{ name: string; state: 'complete' | 'incomplete' }> }>;
  actions: Array<{ memberCreator?: { fullName: string }; date: string; data: { text: string } }>;
  attachments?: TrelloAttachment[];
}

interface TrelloMemberCard {
  name: string;
  shortUrl: string;
  idBoard: string;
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

  return {
    async fetchCard(cardId: string): Promise<Issue> {
      const card = await fetchJson<TrelloCard>(`/cards/${encodeURIComponent(cardId)}`, {
        fields: 'name,desc,url,labels',
        checklists: 'all',
        actions: 'commentCard',
        actions_limit: '100',
        attachments: 'true',
        attachment_fields: 'id,name,url,mimeType',
      });
      const attachments = (card.attachments ?? []).map(toIssueAttachment);
      return {
        source: 'trello',
        key: `trello:${cardId}`,
        number: null,
        title: card.name,
        url: card.url,
        labels: card.labels.map((label) => label.name).filter(Boolean),
        body: [card.desc, ...card.checklists.map(buildChecklistMarkdown)].filter(Boolean).join('\n\n'),
        comments: card.actions
          .map((action) => ({ author: action.memberCreator?.fullName ?? 'unknown', createdAt: action.date, body: action.data.text }))
          .reverse(),
        ...(attachments.length > 0 ? { attachments } : {}),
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
        fetchJson<TrelloMemberCard[]>('/members/me/cards', { filter: 'open', fields: 'name,shortUrl,idBoard,dateLastActivity' }),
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
