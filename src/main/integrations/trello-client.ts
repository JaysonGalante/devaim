import type { AssignedItem, Issue } from '../../shared/contract/issues.ts';
import { UserFacingError } from '../../shared/errors.ts';

export const TRELLO_API_URL = 'https://api.trello.com/1';

export interface TrelloCredentials {
  apiKey: string;
  token: string | null;
}

interface TrelloCard {
  name: string;
  desc: string;
  url: string;
  labels: Array<{ name: string }>;
  checklists: Array<{ name: string; checkItems: Array<{ name: string; state: 'complete' | 'incomplete' }> }>;
  actions: Array<{ memberCreator?: { fullName: string }; date: string; data: { text: string } }>;
}

interface TrelloMemberCard {
  name: string;
  shortUrl: string;
  idBoard: string;
  dateLastActivity: string;
}

export function createTrelloClient(getCredentials: () => TrelloCredentials, apiUrl = TRELLO_API_URL) {
  async function fetchJson<Result>(path: string, params: Record<string, string> = {}): Promise<Result> {
    const { apiKey, token } = getCredentials();
    if (!apiKey || !token) throw new UserFacingError('Add your Trello API key and token in Settings to load Trello cards.');
    const response = await fetch(`${apiUrl}${path}?${new URLSearchParams({ key: apiKey, token, ...params })}`);
    if (!response.ok) {
      throw new UserFacingError('Trello answered {status}: {message}', {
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
      });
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
      };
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

function buildChecklistMarkdown(checklist: TrelloCard['checklists'][number]): string {
  const items = checklist.checkItems.map((item) => `- [${item.state === 'complete' ? 'x' : ' '}] ${item.name}`);
  return [`### ${checklist.name}`, ...items].join('\n');
}
