import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildFakeClaudeInstaller } from './fake-claude-code.ts';

export const VALID_TOKEN = 'valid-token';
export const OPENROUTER_KEY = 'sk-or-v1-demo-key-from-the-sign-in';
export const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const OPENROUTER_CODE = 'demo-authorization-code';

export interface FakeConfluenceAttachment {
  id: string;
  title: string;
  mediaType: string;
  content: Buffer;
}

export interface FakeConfluencePage {
  title: string;
  version: number;
  storage: string;
  children: string[];
  attachments?: FakeConfluenceAttachment[];
}

interface FakeTrelloAttachment {
  id: string;
  name: string;
  mimeType: string;
  content: Buffer;
}

interface FakeTrelloCard {
  name: string;
  desc: string;
  url: string;
  labels: Array<{ name: string }>;
  due?: string | null;
  dueComplete?: boolean;
  list?: { name: string };
  members?: Array<{ fullName: string }>;
  checklists: Array<{ name: string; checkItems: Array<{ name: string; state: 'complete' | 'incomplete' }> }>;
  // The comments, the latest first, as Trello gives them.
  actions: Array<{ id: string; memberCreator?: { fullName: string }; date: string; data: { text: string } }>;
  attachments?: FakeTrelloAttachment[];
  // Answers the actions route with the latest comments, whatever `before` asks, as a broken Trello would.
  ignoresBefore?: boolean;
}

const TRELLO_DEFAULT_ACTIONS_LIMIT = 50;

export interface FakeOllamaModel {
  name: string;
  size: number;
  modified_at: string;
  details?: { parameter_size?: string; quantization_level?: string };
}

export interface FakeServices {
  baseUrl: string;
  trelloUrl: string;
  confluenceUrl: string;
  figmaUrl: string;
  openRouterUrl: string;
  ollamaUrl: string;
  lmStudioUrl: string;
  claudeInstallerUrl: string;
  confluencePages: Map<string, FakeConfluencePage>;
  trelloCards: Map<string, FakeTrelloCard>;
  ollamaModels: FakeOllamaModel[];
  close(): Promise<void>;
}

const OLLAMA_SLOW_PULL_STEPS = 200;
const OLLAMA_SLOW_PULL_STEP_MS = 50;

const FIGMA_PAGES = [
  {
    id: '0:1',
    name: 'Reminder flow',
    frames: [
      { id: '1:1', name: 'Team list' },
      { id: '1:2', name: 'Send a reminder' },
    ],
  },
  { id: '0:2', name: 'Emails', frames: [{ id: '2:1', name: 'Reminder email' }] },
];

export async function startFakeServices(): Promise<FakeServices> {
  const confluencePages = new Map<string, FakeConfluencePage>([
    [
      '100',
      {
        title: 'Spec: weekly reminders',
        version: 3,
        storage: '<h2>Goal</h2><p>Team leads remind late members.</p>',
        children: ['101', '102'],
      },
    ],
    [
      '101',
      {
        title: 'Rights',
        version: 2,
        storage:
          '<p>Team leads only.</p><ac:structured-macro ac:name="info"><ac:rich-text-body><p>Ask Legal.</p></ac:rich-text-body></ac:structured-macro>',
        children: [],
      },
    ],
    [
      '102',
      {
        title: 'Rate limit',
        version: 1,
        storage: '<p>To define. See <a href="https://www.figma.com/design/FigKey1/Reminders?node-id=0-1">the mockups</a>.</p>',
        children: [],
      },
    ],
  ]);
  const trelloCards = new Map<string, FakeTrelloCard>([
    [
      'Rem1',
      {
        name: 'Weekly reminders by team lead',
        desc: 'Team leads send a reminder to late members.',
        url: 'https://trello.com/c/Rem1/1-weekly-reminders',
        labels: [{ name: 'DRI' }, { name: '' }],
        due: '2026-12-20T17:00:00.000Z',
        dueComplete: false,
        list: { name: 'In progress' },
        members: [{ fullName: 'Al' }, { fullName: 'Bea' }],
        checklists: [
          {
            name: 'Specs',
            checkItems: [
              { name: 'Rights', state: 'complete' },
              { name: 'Rate limit', state: 'incomplete' },
            ],
          },
        ],
        actions: [
          { id: 'comment-2', memberCreator: { fullName: 'Bea' }, date: '2026-12-11', data: { text: 'Second comment' } },
          { id: 'comment-1', memberCreator: { fullName: 'Al' }, date: '2026-12-10', data: { text: 'First comment' } },
        ],
      },
    ],
  ]);
  const openRouterChallenges = new Map<string, string>();
  const ollamaModels: FakeOllamaModel[] = [];
  let baseUrl = '';
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const send = (status: number, body: unknown, type = 'application/json') => {
      response.writeHead(status, { 'Content-Type': type });
      response.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    const bytes = await readBytes(request);
    const body = bytes.toString();

    if (url.pathname.startsWith('/trello/1/')) {
      const authHeader = request.headers.authorization ?? '';
      const hasValidAuth = url.searchParams.get('token') === VALID_TOKEN || authHeader.includes(`oauth_token="${VALID_TOKEN}"`);
      if (!hasValidAuth) return send(401, 'invalid token', 'text/plain');
      const route = url.pathname.slice('/trello/1'.length);
      if (route === '/members/me') return send(200, { fullName: 'Demo User', username: 'demo' });
      if (route === '/members/me/boards') return send(200, [{ id: 'board-1', name: 'Boards squad' }]);
      if (route === '/members/me/cards') {
        const memberCards = [
          {
            name: 'Older card',
            shortUrl: 'https://trello.com/c/Old1',
            idBoard: 'board-1',
            labels: [],
            dateLastActivity: '2026-12-01T10:00:00.000Z',
          },
          {
            name: 'Weekly reminders by team lead',
            shortUrl: 'https://trello.com/c/Rem1',
            idBoard: 'board-1',
            labels: [{ name: 'DRI' }, { name: '' }],
            dateLastActivity: '2026-12-12T10:00:00.000Z',
          },
        ];
        const fields = url.searchParams.get('fields')?.split(',') ?? [];
        return send(
          200,
          memberCards.map((card) => Object.fromEntries(Object.entries(card).filter(([field]) => fields.includes(field)))),
        );
      }
      const attachmentDownload = /^\/cards\/([^/]+)\/attachments\/([^/]+)\/download\/(.+)$/.exec(route);
      if (attachmentDownload) {
        const [, cardId = '', attachmentId = ''] = attachmentDownload;
        const card = trelloCards.get(decodeURIComponent(cardId)) ?? trelloCards.get('Rem1');
        const attachment = card?.attachments?.find((item) => item.id === decodeURIComponent(attachmentId));
        if (!attachment) return send(404, 'attachment not found', 'text/plain');
        response.writeHead(200, { 'Content-Type': attachment.mimeType });
        return response.end(attachment.content);
      }
      const cardActions = /^\/cards\/([^/]+)\/actions$/.exec(route);
      if (cardActions) {
        const card = trelloCards.get(decodeURIComponent(cardActions[1] ?? '')) ?? trelloCards.get('Rem1');
        if (!card) return send(404, 'card not found', 'text/plain');
        if (url.searchParams.get('filter') !== 'commentCard') return send(400, 'only comments are faked', 'text/plain');
        const before = card.ignoresBefore ? null : url.searchParams.get('before');
        const start = before ? card.actions.findIndex((action) => action.id === before) + 1 : 0;
        const limit = Number(url.searchParams.get('limit') ?? TRELLO_DEFAULT_ACTIONS_LIMIT);
        return send(200, start === 0 && before ? [] : card.actions.slice(start, start + limit));
      }
      if (route.startsWith('/cards/')) {
        const cardId = decodeURIComponent(route.slice('/cards/'.length).split('/')[0] ?? '');
        const card = trelloCards.get(cardId) ?? trelloCards.get('Rem1');
        if (!card) return send(404, 'card not found', 'text/plain');
        const attachments = (card.attachments ?? []).map((attachment) => ({
          id: attachment.id,
          name: attachment.name,
          mimeType: attachment.mimeType,
          url: `${baseUrl}/trello/1/cards/${encodeURIComponent(cardId)}/attachments/${encodeURIComponent(attachment.id)}/download/${encodeURIComponent(attachment.name)}`,
        }));
        // Like Trello: only the fields asked for, the list and the members when asked, the latest comments first.
        const fields = (url.searchParams.get('fields') ?? '').split(',');
        const cardFields: Record<string, unknown> = { ...card, due: card.due ?? null, dueComplete: card.dueComplete ?? false };
        return send(200, {
          ...Object.fromEntries(fields.filter((field) => field in cardFields).map((field) => [field, cardFields[field]])),
          ...(url.searchParams.get('list') === 'true' && { list: card.list ?? null }),
          ...(url.searchParams.get('members') === 'true' && { members: card.members ?? [] }),
          checklists: card.checklists,
          actions: card.actions.slice(0, Number(url.searchParams.get('actions_limit') ?? TRELLO_DEFAULT_ACTIONS_LIMIT)),
          attachments,
        });
      }
    }

    if (url.pathname.startsWith('/confluence/wiki/api/v2/pages/')) {
      if (!request.headers.authorization?.startsWith('Basic ')) return send(401, { message: 'no auth' });
      const [pageId = '', suffix] = url.pathname.slice('/confluence/wiki/api/v2/pages/'.length).split('/');
      const page = confluencePages.get(pageId);
      if (!page) return send(404, { message: 'not found' });
      if (suffix === 'children') return send(200, { results: page.children.map((id) => ({ id })), _links: {} });
      if (suffix === 'attachments') {
        const attachments = page.attachments ?? [];
        return send(200, {
          results: attachments.map((attachment) => ({
            id: attachment.id,
            title: attachment.title,
            mediaType: attachment.mediaType,
            downloadLink: `/download/attachments/${pageId}/${encodeURIComponent(attachment.title)}`,
          })),
          _links: {},
        });
      }
      if (request.method === 'PUT') {
        const update = JSON.parse(body) as { title: string; version: { number: number }; body: { value: string } };
        if (update.version.number !== page.version + 1) return send(409, { message: 'version conflict' });
        confluencePages.set(pageId, { ...page, title: update.title, version: update.version.number, storage: update.body.value });
        return send(200, { id: pageId });
      }
      return send(200, {
        id: pageId,
        title: page.title,
        version: { number: page.version },
        body: { storage: { value: page.storage } },
        _links: { webui: `/spaces/P/pages/${pageId}` },
      });
    }

    const uploadPath = /^\/confluence\/wiki\/rest\/api\/content\/(\d+)\/child\/attachment(?:\/([^/]+)\/data)?$/.exec(url.pathname);
    if (uploadPath && request.method === 'POST') {
      if (!request.headers.authorization?.startsWith('Basic ')) return send(401, { message: 'no auth' });
      const page = confluencePages.get(uploadPath[1] ?? '');
      if (!page) return send(404, { message: 'not found' });
      const answer = await receiveAttachment(page, uploadPath[2], { headers: request.headers, bytes });
      return send(answer.status, answer.body);
    }

    if (url.pathname.startsWith('/confluence/wiki/download/attachments/')) {
      if (!request.headers.authorization?.startsWith('Basic ')) return send(401, { message: 'no auth' });
      const rest = url.pathname.slice('/confluence/wiki/download/attachments/'.length);
      const slashIndex = rest.indexOf('/');
      const pageId = slashIndex >= 0 ? rest.slice(0, slashIndex) : '';
      const fileName = slashIndex >= 0 ? decodeURIComponent(rest.slice(slashIndex + 1)) : '';
      const attachment = confluencePages.get(pageId)?.attachments?.find((item) => item.title === fileName);
      if (!attachment) return send(404, { message: 'attachment not found' });
      response.writeHead(200, { 'Content-Type': attachment.mediaType });
      return response.end(attachment.content);
    }

    if (url.pathname.startsWith('/figma/v1/')) {
      if (request.headers['x-figma-token'] !== VALID_TOKEN) return send(403, { status: 403, err: 'Invalid token' });
      const route = url.pathname.slice('/figma/v1'.length);
      if (route === '/me') return send(200, { handle: 'demo', email: 'demo@example.com' });
      if (route.startsWith('/images/')) {
        const ids = (url.searchParams.get('ids') ?? '').split(',');
        return send(200, { images: Object.fromEntries(ids.map((id) => [id, `${baseUrl}/figma-images/${encodeURIComponent(id)}.svg`])) });
      }
      if (route.startsWith('/files/')) {
        return send(200, {
          name: 'Reminders',
          document: {
            id: '0:0',
            name: 'Document',
            type: 'DOCUMENT',
            children: FIGMA_PAGES.map((page) => ({
              id: page.id,
              name: page.name,
              type: 'CANVAS',
              children: page.frames.map((frame) => ({ ...frame, type: 'FRAME', absoluteBoundingBox: { width: 1440, height: 900 } })),
            })),
          },
        });
      }
    }

    if (url.pathname === '/openrouter/auth') {
      openRouterChallenges.set(OPENROUTER_CODE, url.searchParams.get('code_challenge') ?? '');
      response.writeHead(302, { Location: `${url.searchParams.get('callback_url')}?code=${OPENROUTER_CODE}` });
      return response.end();
    }

    if (url.pathname === '/openrouter/api/v1/auth/keys' && request.method === 'POST') {
      const exchange = JSON.parse(body) as { code: string; code_verifier: string };
      const challenge = crypto.createHash('sha256').update(exchange.code_verifier).digest('base64url');
      if (openRouterChallenges.get(exchange.code) !== challenge) return send(403, { error: 'Invalid code verifier' });
      return send(200, { key: OPENROUTER_KEY });
    }

    if (url.pathname === '/claude/install.sh') return send(200, buildFakeClaudeInstaller(), 'text/plain');
    if (url.pathname === '/ollama/api/version') return send(200, { version: '0.13.0' });
    if (url.pathname === '/ollama/api/tags') return send(200, { models: ollamaModels });
    if (url.pathname === '/ollama/api/delete' && request.method === 'DELETE') {
      const { model } = JSON.parse(body) as { model: string };
      const index = ollamaModels.findIndex((candidate) => candidate.name === model);
      if (index === -1) return send(404, { error: `model '${model}' not found` });
      ollamaModels.splice(index, 1);
      return send(200, {});
    }
    if (url.pathname === '/ollama/api/pull' && request.method === 'POST') {
      const { model } = JSON.parse(body) as { model: string };
      if (model.includes('missing')) return send(200, { error: `pull model manifest: file does not exist` });
      const isSlow = model.includes('slow');
      const steps = isSlow ? OLLAMA_SLOW_PULL_STEPS : 3;
      let isClosed = false;
      response.on('close', () => (isClosed = true));
      response.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      for (let step = 1; step <= steps && !isClosed; step += 1) {
        response.write(`${JSON.stringify({ status: 'pulling layer', completed: step, total: steps })}\n`);
        await new Promise((resolve) => setTimeout(resolve, isSlow ? OLLAMA_SLOW_PULL_STEP_MS : 1));
      }
      if (!isClosed) {
        if (!ollamaModels.some((candidate) => candidate.name === model)) {
          ollamaModels.push({
            name: model,
            size: 2_500_000_000,
            modified_at: '2026-12-15T10:00:00Z',
            details: { parameter_size: '4B', quantization_level: 'Q4_K_M' },
          });
        }
        response.end(`${JSON.stringify({ status: 'success' })}\n`);
      }
      return;
    }

    if (url.pathname === '/lmstudio/api/v1/models') return send(200, { models: [] });

    if (url.pathname.startsWith('/figma-images/')) {
      const frameId = decodeURIComponent(url.pathname.slice('/figma-images/'.length, -'.svg'.length));
      const frame = FIGMA_PAGES.flatMap((page) => page.frames).find((candidate) => candidate.id === frameId);
      return send(200, buildMockupSvg(frame?.name ?? frameId), 'image/svg+xml');
    }
    return send(404, { message: `No fake route for ${url.pathname}` });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    baseUrl,
    trelloUrl: `${baseUrl}/trello/1`,
    confluenceUrl: `${baseUrl}/confluence`,
    figmaUrl: `${baseUrl}/figma/v1`,
    openRouterUrl: `${baseUrl}/openrouter`,
    ollamaUrl: `${baseUrl}/ollama`,
    lmStudioUrl: `${baseUrl}/lmstudio`,
    claudeInstallerUrl: `${baseUrl}/claude/install.sh`,
    confluencePages,
    trelloCards,
    ollamaModels,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

function readBytes(request: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

// Answers as the reference of Atlassian says. A new attachment has a name of its own. One that is there is updated by its id.
// Confluence blocks a form without the token.
async function receiveAttachment(
  page: FakeConfluencePage,
  attachmentId: string | undefined,
  { headers, bytes }: { headers: http.IncomingHttpHeaders; bytes: Buffer },
): Promise<{ status: number; body: unknown }> {
  if (headers['x-atlassian-token'] !== 'nocheck') return { status: 403, body: { message: 'XSRF check failed' } };
  const form = await new Response(new Uint8Array(bytes), { headers: { 'Content-Type': headers['content-type'] ?? '' } }).formData();
  const file = form.get('file');
  if (!(file instanceof File) || form.get('minorEdit') !== 'true')
    return { status: 400, body: { message: 'file and minorEdit are required' } };
  const attachments = (page.attachments ??= []);
  const updated = attachments.find(({ id }) => id === attachmentId);
  if (attachmentId && !updated) return { status: 404, body: { message: 'attachment not found' } };
  if (!attachmentId && attachments.some(({ title }) => title === file.name)) return { status: 400, body: { message: 'same file name' } };
  const received = { title: file.name, mediaType: file.type, content: Buffer.from(await file.arrayBuffer()) };
  const attachment = updated ? Object.assign(updated, received) : { id: `att-new-${attachments.length}`, ...received };
  if (!updated) attachments.push(attachment);
  return { status: 200, body: { results: [{ id: attachment.id, title: attachment.title }] } };
}

function buildMockupSvg(title: string): string {
  const rows = [0, 1, 2, 3]
    .map(
      (index) =>
        `<rect x="300" y="${220 + index * 120}" width="1040" height="96" rx="12" fill="#ffffff" stroke="#e1e4ea"/><circle cx="360" cy="${268 + index * 120}" r="26" fill="#d9e3ff"/><rect x="410" y="${250 + index * 120}" width="${360 - index * 40}" height="16" rx="8" fill="#c7ccd6"/><rect x="410" y="${280 + index * 120}" width="220" height="12" rx="6" fill="#e1e4ea"/><rect x="1160" y="${248 + index * 120}" width="140" height="40" rx="8" fill="#3d6df5"/>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900" viewBox="0 0 1440 900"><rect width="1440" height="900" fill="#f5f6f8"/><rect width="1440" height="72" fill="#1f2a44"/><rect x="40" y="24" width="140" height="24" rx="6" fill="#3d6df5"/><rect x="0" y="72" width="240" height="828" fill="#ffffff" stroke="#e1e4ea"/><text x="300" y="160" font-family="Helvetica, Arial" font-size="40" font-weight="700" fill="#1f2a44">${title}</text>${rows}</svg>`;
}
