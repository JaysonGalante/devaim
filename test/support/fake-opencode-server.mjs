import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createFakeAgent } from './fake-opencode-agent.mjs';
import { expandCommand, findFiles, listAgents, listCommands, listSkills } from './fake-opencode-folder.mjs';

const FIXTURES_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const PLUGINS_DELAY_MS = Number(process.env.DEVAIM_FAKE_OPENCODE_PLUGINS_DELAY_MS ?? 300);
const SLOW_ROUTE_MS = 400;
const LATE_MODELS_DELAY_MS = 700;
const DEFAULT_SESSION_COUNT = 50;
const CLAUDE_AGENT_ID = 'claude-agent';
const CLAUDE_PROBE_DELAY_MS = Number(process.env.DEVAIM_FAKE_CLAUDE_PROBE_DELAY_MS ?? 1500);
const CLAUDE_MISSING = 'Claude Code is not installed. Install it, then run `claude auth login`.';
const CLAUDE_SIGNED_OUT = 'Claude Code is not logged in. Run `claude auth login` in a terminal.';
const PLUGINS = [{ id: 'opencode.models.dev', source: { type: 'builtin' }, features: { server: true }, state: { status: 'active' } }];
const FAILURE = { _tag: 'UnknownError', message: 'The fake OpenCode failed on purpose.' };
const SERVER_FAILURE = { _tag: 'UnknownError', message: 'Server failed to handle the request. Check server logs for details.' };
const CONFIG_FILES = ['opencode.json', 'opencode.jsonc'];
const JSON_HEADERS = { 'content-type': 'application/json' };
const AUTHORIZATION = `Basic ${Buffer.from(`opencode:${process.env.OPENCODE_PASSWORD ?? ''}`).toString('base64')}`;
const GLOBAL_CONFIG_DIRECTORY =
  process.env.OPENCODE_CONFIG_DIR || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'opencode');
const PROVIDER_POLICIES = listProviderPolicies();
const startedAt = Date.now();
const loadedFolders = new Map();
let claudeConnectedAt = null;
let claudeProblem;

const SESSION_ROUTE = /^(GET|POST|DELETE) \/api\/session\/([^/]+)(\/(?:model|move|agent))?$/;
const CONVERSATION_ROUTE = /^(GET|POST) \/api\/session\/([^/]+)\/(message|inbox|prompt|command|interrupt)$/;
const MESSAGE_ROUTE = /^GET \/api\/session\/([^/]+)\/message\/([^/]+)$/;
const INBOX_ROUTE = /^DELETE \/api\/session\/([^/]+)\/inbox\/([^/]+)$/;
const REQUEST_ROUTE = /^(POST|DELETE) \/api\/session\/([^/]+)\/(permission|form)\/([^/]+?)(\/reply)?$/;
const CREDENTIAL_ROUTE = /^DELETE \/api\/credential\/([^/]+)$/;
const INTEGRATION_ROUTE = /^(GET|POST|DELETE) \/api\/integration\/([^/]+)(?:\/connect\/(key|oauth)(?:\/([^/]+)(\/complete)?)?)?$/;
// What devaim reads again and again says nothing of what the user did.
const POLLED_ROUTES = new Set([
  'GET /api/plugin',
  'GET /api/model',
  'GET /api/model/default',
  'GET /api/agent',
  'GET /api/command',
  'GET /api/skill',
  `GET /api/integration/${CLAUDE_AGENT_ID}`,
]);
const oauthAttempts = new Map();
let oauthAttemptSequence = 0;
const agent = createFakeAgent({
  readSession: (sessionId) => readSessions().find(({ id }) => id === sessionId),
  createSession: (body) => createSession(JSON.stringify(body)),
  messagesPath: path.join(path.dirname(findSessionsPath()), 'fake-messages.json'),
  model: readConfiguredModel(),
});

const ROUTES = {
  'GET /api/plugin': ({ location }) => ({ location, data: hasWaited(PLUGINS_DELAY_MS) ? PLUGINS : [] }),
  'GET /api/model': ({ location }) => ({ location, data: listVisibleModels() }),
  'GET /api/model/default': ({ location }) => ({ location, data: listVisibleModels()[0] ?? null }),
  'GET /api/agent': ({ location }) => ({ location, data: listAgents(location.directory) }),
  'GET /api/command': ({ location }) => ({ location, data: listCommands(location.directory) }),
  'GET /api/skill': ({ location }) => ({ location, data: listSkills(location.directory) }),
  'GET /api/fs/find': ({ location, query }) => ({ location, data: findFiles(location.directory, query) }),
  'GET /api/location': ({ location }) => describeLocation(location.directory),
  'GET /api/session': ({ query }) => listSessions(query),
  'POST /api/session': ({ body }) => createSession(body),
  'GET /api/integration': ({ location }) => ({ location, data: hasWaited(PLUGINS_DELAY_MS) ? listIntegrations() : [] }),
  [`GET /api/integration/${CLAUDE_AGENT_ID}`]: ({ location }) =>
    hasWaited(PLUGINS_DELAY_MS) ? { location, data: describeClaudeAgentIntegration() } : integrationNotFound(CLAUDE_AGENT_ID),
  [`POST /api/integration/${CLAUDE_AGENT_ID}/connect/external`]: () => connectClaudeAgent(),
  'GET /api/config': ({ location }) => listConfigDocuments(location.directory),
  'DELETE /api/debug/location': ({ location }) => forgetFolder(location.directory),
};

const server = http.createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', async () => {
    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://127.0.0.1');
    const route = `${request.method} ${pathname}`;
    const location = { directory: path.resolve(searchParams.get('location[directory]') ?? process.cwd()) };
    recordRequest(route, body);
    if (route === process.env.DEVAIM_FAKE_OPENCODE_CRASHING_ROUTE) process.exit(1);
    if (route === process.env.DEVAIM_FAKE_OPENCODE_STALLED_ROUTE) return;
    // As the first message to a server that has just started.
    if (route === process.env.DEVAIM_FAKE_OPENCODE_SLOW_ROUTE) await setTimeout(SLOW_ROUTE_MS);
    if (route === process.env.DEVAIM_FAKE_OPENCODE_STALLED_BODY_ROUTE) {
      response.writeHead(200, JSON_HEADERS).write('[');
      return;
    }
    if (route === process.env.DEVAIM_FAKE_OPENCODE_FAILING_ROUTE) {
      response.writeHead(500, JSON_HEADERS).end(JSON.stringify(FAILURE));
      return;
    }
    if (route === 'GET /api/event' && request.headers.authorization === AUTHORIZATION) {
      agent.follow(response);
      return;
    }
    const answer =
      route in ROUTES
        ? ROUTES[route]({ location, body, query: searchParams })
        : await answerRouteWithParameters(route, body, location, searchParams);
    if (request.headers.authorization !== AUTHORIZATION) response.writeHead(401).end();
    else if (answer === undefined) response.writeHead(404).end();
    else if (answer === null) response.writeHead(204).end();
    else if (answer instanceof ErrorAnswer) response.writeHead(answer.status, JSON_HEADERS).end(JSON.stringify(answer.body));
    else response.writeHead(200, JSON_HEADERS).end(JSON.stringify(answer));
  });
});
server.listen(0, '127.0.0.1', () => process.stdout.write(`${JSON.stringify({ url: `http://127.0.0.1:${server.address().port}` })}\n`));
if (!process.env.DEVAIM_FAKE_OPENCODE_IGNORES_CLOSE) process.stdin.on('end', () => process.exit(0)).resume();

function answerRouteWithParameters(route, body, location, query) {
  for (const answerRoute of [
    answerSessionRoute,
    answerConversationRoute,
    answerMessageRoute,
    answerInboxRoute,
    answerRequestRoute,
    answerCredentialRoute,
    answerIntegrationRoute,
  ]) {
    const answer = answerRoute(route, body, location, query);
    if (answer !== undefined) return answer;
  }
  return undefined;
}

function listVisibleModels() {
  // OpenCode 2.5.1 lists no model until its plugins load them
  if (!hasWaited(PLUGINS_DELAY_MS)) return [];
  if (process.env.DEVAIM_FAKE_OPENCODE_FREE_MODELS && !hasWaited(LATE_MODELS_DELAY_MS)) {
    return readJson(path.join(FIXTURES_DIRECTORY, 'opencode-free-models.json'));
  }
  return [...listModels(), ...listClaudeAgentModels(), ...listLocalProviderModels(), ...listFreeModels()].filter((model) =>
    isProviderAllowed(model.providerID),
  );
}

function listModels() {
  const models = readJson(path.join(FIXTURES_DIRECTORY, 'opencode-models.json'));
  return hasWaited(LATE_MODELS_DELAY_MS) ? models : models.slice(0, 1);
}

function listClaudeAgentModels() {
  if (findClaudeAgentConnections().length === 0) return [];
  if (claudeConnectedAt !== null && (!hasProbedClaudeCode() || probeClaudeCode())) return [];
  return readJson(path.join(FIXTURES_DIRECTORY, 'opencode-claude-agent-models.json'));
}

function listLocalProviderModels() {
  const { providers = {} } = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT || '{}');
  const ollamaModels = providers.ollama?.models ?? {};
  // OpenCode 2.5.1 gives a model of the config these defaults
  return Object.entries(ollamaModels).map(([id, info]) => ({
    id,
    modelID: id,
    providerID: 'ollama',
    name: info?.name ?? id,
    capabilities: { tools: true, input: ['text', 'image'], output: ['text'] },
    variants: [],
    time: { released: 0 },
    cost: [],
    status: 'active',
    enabled: true,
    limit: { context: 200_000, output: 32_000 },
  }));
}

function listFreeModels() {
  const areFreeModelsDisabled = ['1', 'true'].includes(process.env.OPENCODE_DISABLE_FREE_MODELS?.toLowerCase() ?? '');
  if (!process.env.DEVAIM_FAKE_OPENCODE_FREE_MODELS || areFreeModelsDisabled) return [];
  return readJson(path.join(FIXTURES_DIRECTORY, 'opencode-free-models.json'));
}

function listProviderPolicies() {
  const { policies = [] } = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT || '{}');
  return policies.filter((policy) => policy.action === 'provider.use');
}

function isProviderAllowed(providerId) {
  let allowed = true;
  for (const policy of PROVIDER_POLICIES) {
    if (policy.resource === '*' || policy.resource === providerId) allowed = policy.effect === 'allow';
  }
  return allowed;
}

function describeClaudeAgentIntegration() {
  const problem = claudeConnectedAt !== null && hasProbedClaudeCode() ? probeClaudeCode() : null;
  return {
    id: CLAUDE_AGENT_ID,
    name: 'Claude Agent',
    methods: [{ id: 'claude-login', type: 'external', label: 'Claude Code login (claude auth login)' }],
    connections: findClaudeAgentConnections().map((connection) =>
      problem ? { ...connection, status: { status: 'needs_auth', message: problem } } : connection,
    ),
  };
}

function connectClaudeAgent() {
  if (!hasWaited(PLUGINS_DELAY_MS)) return integrationNotFound(CLAUDE_AGENT_ID);
  const connection = { type: 'credential', id: `cred_claude_${Date.now()}`, label: 'Claude Agent', method: 'external' };
  saveAccountConnection(CLAUDE_AGENT_ID, connection, 'Claude Agent');
  claudeConnectedAt = Date.now();
  claudeProblem = undefined;
  return null;
}

function findClaudeAgentConnections() {
  return readAccounts().find((account) => account.id === CLAUDE_AGENT_ID)?.connections ?? [];
}

function hasProbedClaudeCode() {
  const holdPath = process.env.DEVAIM_FAKE_CLAUDE_PROBE_HOLD;
  if (holdPath && fs.existsSync(holdPath)) return false;
  return Date.now() - claudeConnectedAt >= CLAUDE_PROBE_DELAY_MS;
}

function probeClaudeCode() {
  if (claudeProblem !== undefined) return claudeProblem;
  const executable = process.env.OPENCODE_CLAUDE_PATH;
  if (!executable || !fs.existsSync(executable)) claudeProblem = CLAUDE_MISSING;
  else {
    const { stdout } = spawnSync(executable, ['auth', 'status'], { encoding: 'utf8' });
    claudeProblem = parseLoginStatus(stdout).loggedIn ? null : CLAUDE_SIGNED_OUT;
  }
  return claudeProblem;
}

function parseLoginStatus(output) {
  try {
    return JSON.parse(output);
  } catch {
    return { loggedIn: false };
  }
}

function findSessionsPath() {
  if (process.env.DEVAIM_FAKE_OPENCODE_SESSIONS) return process.env.DEVAIM_FAKE_OPENCODE_SESSIONS;
  const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(dataHome, 'opencode', 'fake-sessions.json');
}

function readSessions() {
  const sessionsPath = findSessionsPath();
  return fs.existsSync(sessionsPath) ? readJson(sessionsPath) : [];
}

// Gives what OpenCode 2.5.1 answers when it cannot write its database, or nothing once the sessions are saved
function writeSessions(sessions) {
  const sessionsPath = findSessionsPath();
  try {
    fs.mkdirSync(path.dirname(sessionsPath), { recursive: true });
    fs.writeFileSync(sessionsPath, JSON.stringify(sessions));
    return null;
  } catch {
    return new ErrorAnswer(500, SERVER_FAILURE);
  }
}

function describeLocation(directory) {
  if (!fs.existsSync(directory)) return locationNotFound(directory);
  return { directory, project: { id: loadFolder(directory).projectId, directory, canonical: directory } };
}

// OpenCode 2.5.1 names the project of a folder after its Git origin or first commit, which its worktrees share
function findProjectId(directory) {
  const readGit = (...args) => spawnSync('git', args, { cwd: directory, encoding: 'utf8' }).stdout?.trim();
  const origin = readGit('config', '--get', 'remote.origin.url');
  return createHash('sha1')
    .update(origin || readGit('rev-list', '--max-parents=0', 'HEAD') || directory)
    .digest('hex');
}

// A session that a test wrote without a project belongs to every project
function listSessions(query) {
  const project = query.get('project');
  const direction = query.get('order') === 'asc' ? 1 : -1;
  const sessions = readSessions()
    .filter((session) => !project || !session.projectID || session.projectID === project)
    .filter((session) => !query.has('parentID') || (session.parentID ?? 'null') === query.get('parentID'))
    .sort((first, second) => direction * (first.time.updated - second.time.updated));
  return { data: sessions.slice(0, Number(query.get('limit') ?? DEFAULT_SESSION_COUNT)), cursor: {} };
}

function createSession(body) {
  const { location, parentID, title } = JSON.parse(body || '{}');
  const sessions = readSessions();
  const parent = sessions.find((session) => session.id === parentID);
  const directory = path.resolve(parent?.location.directory ?? location?.directory ?? process.cwd());
  const now = Date.now();
  const id = `ses_fake_${now}_${sessions.length + 1}`;
  const session = {
    id,
    ...(parentID && { parentID }),
    ...(title && { title }),
    projectID: findProjectId(directory),
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: now, updated: now },
    location: { directory },
  };
  return writeSessions([...sessions, session]) ?? { data: session };
}

function answerSessionRoute(route, body) {
  const [, method, rawSessionId, subPath] = route.match(SESSION_ROUTE) ?? [];
  const isRead = method === 'GET' && !subPath;
  const isRemoval = method === 'DELETE' && !subPath;
  const isChange = method === 'POST' && Boolean(subPath);
  if (!rawSessionId || !(isRead || isRemoval || isChange)) return undefined;
  const sessionId = decodeURIComponent(rawSessionId);
  const sessions = readSessions();
  const session = sessions.find((candidate) => candidate.id === sessionId);
  if (!session) return sessionNotFound(sessionId);
  if (isRead) return { data: session };
  if (isRemoval) return writeSessions(removeSession(sessions, sessionId));
  if (subPath === '/model') {
    // OpenCode 2.5.1 keeps the variant it gets, even an unknown one, and saves "default" when it gets none
    const { model } = JSON.parse(body);
    session.model = { ...model, variant: model.variant ?? 'default' };
    session.time = { ...session.time, updated: Date.now() };
  } else if (subPath === '/agent') {
    // OpenCode 2.5.1 takes any name, even that of no agent
    const { agent: name } = JSON.parse(body);
    agent.tellSwitch(sessionId, { agent: name, ...(session.agent && { previous: session.agent }) });
    session.agent = name;
  } else {
    const { directory } = JSON.parse(body);
    session.location = { directory };
    session.projectID = findProjectId(directory);
    loadFolder(directory);
  }
  return writeSessions(sessions);
}

function answerConversationRoute(route, body, _location, query) {
  const [, method, rawSessionId, subject] = route.match(CONVERSATION_ROUTE) ?? [];
  if (!rawSessionId || (method === 'POST') !== ['prompt', 'command', 'interrupt'].includes(subject)) return undefined;
  const sessionId = decodeURIComponent(rawSessionId);
  if (!readSessions().some(({ id }) => id === sessionId)) return sessionNotFound(sessionId);
  if (subject === 'prompt') return answerPrompt(sessionId, JSON.parse(body));
  if (subject === 'command') return answerCommand(sessionId, JSON.parse(body));
  if (subject === 'interrupt') return agent.interrupt(sessionId, { resume: query.get('resume') === 'true' });
  return subject === 'inbox' ? agent.listInbox(sessionId) : agent.listMessages(sessionId, query);
}

function answerPrompt(sessionId, prompt) {
  const { directory } = readSessions().find(({ id }) => id === sessionId).location;
  const missing = (prompt.files ?? []).find(({ uri }) => uri.startsWith('file:') && !fs.existsSync(fileURLToPath(uri)));
  if (!missing) return agent.prompt(sessionId, prompt, listSkills(directory));
  const message = `Unable to read attachment: ${missing.uri}`;
  return new ErrorAnswer(400, { _tag: 'InvalidRequestError', message, field: 'files' });
}

// A command writes a message of the user, and OpenCode answers nothing of it
function answerCommand(sessionId, { name, text, files }) {
  const { directory } = readSessions().find(({ id }) => id === sessionId).location;
  const message = expandCommand(directory, name, text);
  if (message === null) return new ErrorAnswer(404, { _tag: 'CommandNotFoundError', command: name, message: `Command not found: ${name}` });
  const answer = answerPrompt(sessionId, { text: message, files });
  return answer instanceof ErrorAnswer ? answer : null;
}

function answerMessageRoute(route) {
  const [, sessionId, messageId] = route.match(MESSAGE_ROUTE)?.map(decodeURIComponent) ?? [];
  if (!sessionId) return undefined;
  if (!readSessions().some(({ id }) => id === sessionId)) return sessionNotFound(sessionId);
  const data = agent.findMessage(sessionId, messageId);
  if (data) return { data };
  const message = `Message not found: ${messageId}`;
  return new ErrorAnswer(404, { _tag: 'MessageNotFoundError', sessionID: sessionId, messageID: messageId, message });
}

// OpenCode 2.5.1 answers the same for a message that the agent has read
function answerInboxRoute(route) {
  const [, rawSessionId, rawMessageId] = route.match(INBOX_ROUTE) ?? [];
  if (!rawSessionId) return undefined;
  const sessionId = decodeURIComponent(rawSessionId);
  if (!readSessions().some(({ id }) => id === sessionId)) return sessionNotFound(sessionId);
  agent.cancelMessage(sessionId, decodeURIComponent(rawMessageId));
  return null;
}

function answerRequestRoute(route, body) {
  const [, method, rawSessionId, subject, rawRequestId, replySuffix] = route.match(REQUEST_ROUTE) ?? [];
  if (!rawSessionId || (method === 'POST') !== Boolean(replySuffix) || (subject === 'permission' && method === 'DELETE')) return undefined;
  const [sessionId, requestId] = [rawSessionId, rawRequestId].map(decodeURIComponent);
  if (!readSessions().some(({ id }) => id === sessionId)) return sessionNotFound(sessionId);
  if (subject === 'permission') {
    return agent.replyToPermission(sessionId, requestId, JSON.parse(body)) ? null : requestNotFound('Permission', { requestID: requestId });
  }
  const isClosed = method === 'POST' ? agent.replyToForm(sessionId, requestId, JSON.parse(body)) : agent.cancelForm(sessionId, requestId);
  return isClosed ? null : requestNotFound('Form', { id: requestId });
}

function requestNotFound(subject, ids) {
  return new ErrorAnswer(404, {
    _tag: `${subject}NotFoundError`,
    ...ids,
    message: `${subject} request not found: ${Object.values(ids)[0]}`,
  });
}

// The model of the config, for a session that has none of its own
function readConfiguredModel() {
  const [providerID, ...id] = (JSON.parse(process.env.OPENCODE_CONFIG_CONTENT || '{}').model ?? 'fake/model').split('#')[0].split('/');
  return { providerID, id: id.join('/') };
}

// OpenCode 2.5.1 deletes the sessions of its sub-agents too, and those of theirs
function removeSession(sessions, sessionId) {
  const others = sessions.filter(({ id }) => id !== sessionId);
  const children = others.filter(({ parentID }) => parentID === sessionId);
  return children.reduce((left, child) => removeSession(left, child.id), others);
}

function answerIntegrationRoute(route, body, location) {
  const [, method, rawProviderId, connectKind, rawAttemptId, completeSuffix] = route.match(INTEGRATION_ROUTE) ?? [];
  if (!rawProviderId) return undefined;
  const providerId = decodeURIComponent(rawProviderId);
  if (!hasWaited(PLUGINS_DELAY_MS)) return answerUnknownIntegration(providerId, method, connectKind, rawAttemptId);
  if (method === 'GET' && !connectKind) {
    return { location, data: describeIntegration(providerId) };
  }
  if (method === 'POST' && connectKind === 'key' && !rawAttemptId) {
    saveAccountConnection(providerId, { type: 'credential', id: `cred_key_${Date.now()}`, label: 'API key', method: 'key' });
    return null;
  }
  if (method === 'POST' && connectKind === 'oauth' && !rawAttemptId) {
    const { methodID = 'oauth', answer = {} } = JSON.parse(body || '{}');
    oauthAttemptSequence += 1;
    const attemptID = `con_${oauthAttemptSequence}`;
    const created = Date.now();
    const attempt = buildOAuthAttempt(providerId, methodID, attemptID, created, answer);
    oauthAttempts.set(attemptID, { ...attempt, providerId, methodID, status: 'pending', createdAt: created });
    return { location, data: attempt };
  }
  if (connectKind === 'oauth' && rawAttemptId) {
    const attemptID = decodeURIComponent(rawAttemptId);
    const stored = oauthAttempts.get(attemptID);
    const attempt = stored?.providerId === providerId ? stored : undefined;
    if (method === 'DELETE' && !completeSuffix) {
      if (attempt) oauthAttempts.delete(attemptID);
      return null;
    }
    if (!attempt) return attemptNotFound(providerId, attemptID);
    if (method === 'GET' && !completeSuffix) {
      maybeCompleteOAuthAttempt(attempt);
      return { location, data: { status: attempt.status, time: attempt.time } };
    }
    if (method === 'POST' && completeSuffix === '/complete') {
      completeOAuthAttempt(attempt);
      return null;
    }
  }
  return undefined;
}

// OpenCode 2.5.1 lists every provider it knows, signed in or not, and the MCP servers that it loaded and that sign in
function listIntegrations() {
  const otherIds = readAccounts().map(({ id }) => id);
  const providerIds = new Set(['openai', 'github-copilot', ...otherIds.filter((id) => id !== CLAUDE_AGENT_ID)]);
  return [describeClaudeAgentIntegration(), ...[...providerIds].map(describeIntegration)];
}

// What OpenCode 2.5.1 answers for a provider it does not know
function answerUnknownIntegration(providerId, method, connectKind, rawAttemptId) {
  if (method === 'POST' && connectKind === 'oauth' && !rawAttemptId) return new ErrorAnswer(500, SERVER_FAILURE);
  if (method === 'DELETE') return null;
  return integrationNotFound(providerId);
}

function describeIntegration(providerId) {
  const account = readAccounts().find(({ id }) => id === providerId);
  const connections = account?.connections ?? [];
  if (providerId === 'openai') {
    return {
      id: 'openai',
      name: 'OpenAI',
      methods: [
        { id: 'chatgpt-token-sharing', type: 'oauth', label: 'Sign in with ChatGPT' },
        { type: 'key', label: 'API key' },
      ],
      connections,
    };
  }
  if (providerId === 'github-copilot') {
    return {
      id: 'github-copilot',
      name: 'GitHub Copilot',
      methods: [
        {
          id: 'device',
          type: 'oauth',
          label: 'Login with GitHub Copilot',
          form: [
            {
              type: 'string',
              key: 'deploymentType',
              title: 'Select GitHub deployment type',
              required: true,
              options: [
                { label: 'GitHub.com', value: 'github.com', description: 'Public' },
                { label: 'GitHub Enterprise', value: 'enterprise', description: 'Data residency or self-hosted' },
              ],
            },
            {
              type: 'string',
              key: 'enterpriseUrl',
              title: 'Enter your GitHub Enterprise URL or domain',
              placeholder: 'company.ghe.com or https://company.ghe.com',
              required: true,
              when: [{ key: 'deploymentType', op: 'eq', value: 'enterprise' }],
            },
          ],
        },
      ],
      connections,
    };
  }
  return {
    id: providerId,
    name: account?.name ?? providerId,
    ...(providerId.startsWith('mcp_') && { metadata: { source: 'mcp' } }),
    methods: [
      { id: 'oauth', type: 'oauth', label: `Sign in with ${providerId}` },
      { type: 'key', label: 'API key' },
    ],
    connections,
  };
}

function buildOAuthAttempt(providerId, methodID, attemptID, created, answer) {
  const time = { created, expires: created + 300_000 };
  if (providerId === 'github-copilot') {
    const host =
      answer.deploymentType === 'enterprise' && answer.enterpriseUrl ? answer.enterpriseUrl.replace(/^https?:\/\//, '') : 'github.com';
    return {
      attemptID,
      url: `https://${host}/login/device`,
      instructions: 'Enter code: DEMO-1234',
      mode: 'auto',
      time,
    };
  }
  return {
    attemptID,
    url: `https://auth.example.test/${encodeURIComponent(providerId)}/${encodeURIComponent(methodID)}`,
    instructions: 'Complete authorization in your browser. This window will close automatically.',
    mode: 'auto',
    paste: true,
    time,
  };
}

function maybeCompleteOAuthAttempt(attempt) {
  if (attempt.status !== 'pending') return;
  const delaySetting = process.env.DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS;
  if (delaySetting === 'never') return;
  const delayMs = delaySetting !== undefined ? Number(delaySetting) : 250;
  if (Date.now() - attempt.createdAt >= delayMs) completeOAuthAttempt(attempt);
}

function completeOAuthAttempt(attempt) {
  if (attempt.status === 'complete') return;
  attempt.status = 'complete';
  saveAccountConnection(attempt.providerId, {
    type: 'credential',
    id: `cred_oauth_${Date.now()}`,
    label: attempt.providerId,
    method: 'oauth',
  });
}

function saveAccountConnection(providerId, connection, name = providerId) {
  const accounts = readAccounts();
  const others = accounts.filter((account) => account.id !== providerId);
  const existing = accounts.find((account) => account.id === providerId);
  const nextConnections = [...(existing?.connections ?? []), connection];
  writeAccounts([...others, { id: providerId, name: existing?.name ?? name, connections: nextConnections }]);
}

// OpenCode 2.5.1 answers the same for a credential that is gone
function answerCredentialRoute(route) {
  const [, rawCredentialId] = route.match(CREDENTIAL_ROUTE) ?? [];
  if (!rawCredentialId) return undefined;
  const credentialId = decodeURIComponent(rawCredentialId);
  const accounts = readAccounts().map((account) => ({
    ...account,
    connections: account.connections.filter((connection) => connection.id !== credentialId),
  }));
  writeAccounts(accounts.filter((account) => account.connections.length > 0));
  return null;
}

function readAccounts() {
  const accountsPath = process.env.DEVAIM_FAKE_OPENCODE_ACCOUNTS;
  return accountsPath && fs.existsSync(accountsPath) ? readJson(accountsPath) : [];
}

function writeAccounts(accounts) {
  if (process.env.DEVAIM_FAKE_OPENCODE_ACCOUNTS) fs.writeFileSync(process.env.DEVAIM_FAKE_OPENCODE_ACCOUNTS, JSON.stringify(accounts));
}

function listConfigDocuments(directory) {
  return fs.existsSync(directory) ? loadFolder(directory).documents : locationNotFound(directory);
}

// OpenCode 2.5.1 keeps the config and the project of a folder. It sees an edit of the config late, or never for a symlink,
// a secret file or a folder made again, and never a change of the project. The fake one sees none, until it forgets the folder.
function loadFolder(directory) {
  const folder = loadedFolders.get(directory) ?? {
    projectId: findProjectId(directory),
    documents: readConfigDocuments([GLOBAL_CONFIG_DIRECTORY, directory]),
  };
  loadedFolders.set(directory, folder);
  return folder;
}

// OpenCode 2.5.1 keeps the sign-ins that wait for the browser with the folder of their request, here always its own one
function forgetFolder(directory) {
  loadedFolders.delete(directory);
  if (directory === process.cwd()) oauthAttempts.clear();
  return null;
}

function readConfigDocuments(directories) {
  const seen = new Set();
  const documents = [];
  for (const directory of directories) {
    const configPath = CONFIG_FILES.map((fileName) => path.join(directory, fileName)).find((candidate) => fs.existsSync(candidate));
    if (!configPath) continue;
    const resolved = path.resolve(configPath);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    documents.push({ type: 'document', path: configPath, info: normalizeConfig(readJsonc(configPath)) });
  }
  return documents;
}

function readJsonc(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const stripped = raw.replace(/"(?:\\[\s\S]|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (match) => (match.startsWith('"') ? match : ''));
  return JSON.parse(stripped);
}

function normalizeConfig({ mcp, ...config }) {
  if (!mcp) return config;
  const { servers = {}, ...members } = mcp;
  const opencode1Servers = Object.entries(members).map(([name, { enabled, ...server }]) => [
    name,
    enabled === undefined ? server : { ...server, disabled: !enabled },
  ]);
  return { ...config, mcp: { servers: { ...Object.fromEntries(opencode1Servers), ...servers } } };
}

// An error that OpenCode answers with its status and a JSON body, as its API spec declares
class ErrorAnswer {
  constructor(status, body) {
    this.status = status;
    this.body = body;
  }
}

function integrationNotFound(integrationID) {
  return new ErrorAnswer(404, { _tag: 'IntegrationNotFoundError', integrationID, message: `Integration not found: ${integrationID}` });
}

function attemptNotFound(integrationID, attemptID) {
  const message = `OAuth attempt not found: ${attemptID}`;
  return new ErrorAnswer(404, { _tag: 'IntegrationAttemptNotFoundError', integrationID, attemptID, message });
}

function locationNotFound(directory) {
  return new ErrorAnswer(404, {
    _tag: 'LocationNotFoundError',
    location: { directory },
    message: `Location not found: ${directory}`,
  });
}

function sessionNotFound(sessionID) {
  return new ErrorAnswer(404, { _tag: 'SessionNotFoundError', sessionID, message: `Session not found: ${sessionID}` });
}

function hasWaited(delayMs) {
  return Date.now() - startedAt >= delayMs;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function recordRequest(route, body) {
  if (!process.env.DEVAIM_FAKE_OPENCODE_RECORD || POLLED_ROUTES.has(route)) return;
  fs.appendFileSync(process.env.DEVAIM_FAKE_OPENCODE_RECORD, `${JSON.stringify([...route.split(' '), ...(body ? [body] : [])])}\n`);
}
