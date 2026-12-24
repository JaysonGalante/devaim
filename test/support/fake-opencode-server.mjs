import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const PLUGINS_DELAY_MS = Number(process.env.DEVAIM_FAKE_OPENCODE_PLUGINS_DELAY_MS ?? 300);
const LATE_MODELS_DELAY_MS = 700;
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
const loadedConfigs = new Map();
let claudeConnectedAt = null;
let claudeProblem;

const SESSION_ROUTE = /^(GET|POST) \/api\/session\/([^/]+)(\/(?:model|move))?$/;
const INTEGRATION_ROUTE = /^(GET|POST|DELETE) \/api\/integration\/([^/]+)(?:\/connect\/(key|oauth)(?:\/([^/]+)(\/complete)?)?)?$/;
const POLLED_ROUTES = new Set(['GET /api/plugin', 'GET /api/model', `GET /api/integration/${CLAUDE_AGENT_ID}`]);
const oauthAttempts = new Map();
let oauthAttemptSequence = 0;

const ROUTES = {
  'GET /api/plugin': ({ location }) => ({ location, data: hasWaited(PLUGINS_DELAY_MS) ? PLUGINS : [] }),
  'GET /api/model': ({ location }) => ({ location, data: listVisibleModels() }),
  'POST /api/session': ({ body }) => createSession(body),
  [`GET /api/integration/${CLAUDE_AGENT_ID}`]: ({ location }) =>
    hasWaited(PLUGINS_DELAY_MS) ? { location, data: describeClaudeAgentIntegration() } : integrationNotFound(CLAUDE_AGENT_ID),
  [`POST /api/integration/${CLAUDE_AGENT_ID}/connect/external`]: () => connectClaudeAgent(),
  'GET /api/config': ({ location }) => listConfigDocuments(location.directory),
  'DELETE /api/debug/location': ({ location }) => forgetFolder(location.directory),
};

const server = http.createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://127.0.0.1');
    const route = `${request.method} ${pathname}`;
    const location = { directory: path.resolve(searchParams.get('location[directory]') ?? process.cwd()) };
    recordRequest(route, body);
    if (route === process.env.DEVAIM_FAKE_OPENCODE_CRASHING_ROUTE) process.exit(1);
    if (route === process.env.DEVAIM_FAKE_OPENCODE_STALLED_ROUTE) return;
    if (route === process.env.DEVAIM_FAKE_OPENCODE_STALLED_BODY_ROUTE) {
      response.writeHead(200, JSON_HEADERS).write('[');
      return;
    }
    if (route === process.env.DEVAIM_FAKE_OPENCODE_FAILING_ROUTE) {
      response.writeHead(500, JSON_HEADERS).end(JSON.stringify(FAILURE));
      return;
    }
    const sessionAnswer = answerSessionRoute(route, body);
    const answer =
      route in ROUTES
        ? ROUTES[route]({ location, body })
        : sessionAnswer !== undefined
          ? sessionAnswer
          : answerIntegrationRoute(route, body, location);
    if (request.headers.authorization !== AUTHORIZATION) response.writeHead(401).end();
    else if (answer === undefined) response.writeHead(404).end();
    else if (answer === null) response.writeHead(204).end();
    else if (answer instanceof ErrorAnswer) response.writeHead(answer.status, JSON_HEADERS).end(JSON.stringify(answer.body));
    else response.writeHead(200, JSON_HEADERS).end(JSON.stringify(answer));
  });
});
server.listen(0, '127.0.0.1', () => process.stdout.write(`${JSON.stringify({ url: `http://127.0.0.1:${server.address().port}` })}\n`));
if (!process.env.DEVAIM_FAKE_OPENCODE_IGNORES_CLOSE) process.stdin.on('end', () => process.exit(0)).resume();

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
  const accountsPath = process.env.DEVAIM_FAKE_OPENCODE_ACCOUNTS;
  const accounts = accountsPath && fs.existsSync(accountsPath) ? readJson(accountsPath) : [];
  const connection = { type: 'credential', id: `cred_claude_${Date.now()}`, label: 'Claude Agent', method: 'external' };
  const others = accounts.filter((account) => account.id !== CLAUDE_AGENT_ID);
  const existing = accounts.find((account) => account.id === CLAUDE_AGENT_ID)?.connections ?? [];
  if (accountsPath)
    fs.writeFileSync(
      accountsPath,
      JSON.stringify([...others, { id: CLAUDE_AGENT_ID, name: 'Claude Agent', connections: [...existing, connection] }]),
    );
  claudeConnectedAt = Date.now();
  claudeProblem = undefined;
  return null;
}

function findClaudeAgentConnections() {
  const accountsPath = process.env.DEVAIM_FAKE_OPENCODE_ACCOUNTS;
  if (!accountsPath || !fs.existsSync(accountsPath)) return [];
  return readJson(accountsPath).find((account) => account.id === CLAUDE_AGENT_ID)?.connections ?? [];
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

function createSession(body) {
  const directory = path.resolve(JSON.parse(body || '{}').location?.directory ?? process.cwd());
  const sessionsPath = findSessionsPath();
  const sessions = fs.existsSync(sessionsPath) ? readJson(sessionsPath) : [];
  const now = Date.now();
  const id = `ses_fake_${now}_${sessions.length + 1}`;
  const session = {
    id,
    projectID: createHash('sha1').update(directory).digest('hex'),
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: now, updated: now },
    location: { directory },
  };
  fs.mkdirSync(path.dirname(sessionsPath), { recursive: true });
  fs.writeFileSync(sessionsPath, JSON.stringify([...sessions, session]));
  return { data: session };
}

function answerSessionRoute(route, body) {
  const [, method, rawSessionId, subPath] = route.match(SESSION_ROUTE) ?? [];
  const isRead = method === 'GET' && !subPath;
  const isChange = method === 'POST' && Boolean(subPath);
  if (!rawSessionId || !(isRead || isChange)) return undefined;
  const sessionId = decodeURIComponent(rawSessionId);
  const sessionsPath = findSessionsPath();
  const sessions = fs.existsSync(sessionsPath) ? readJson(sessionsPath) : [];
  const session = sessions.find((candidate) => candidate.id === sessionId);
  if (!session) return sessionNotFound(sessionId);
  if (isRead) return { data: session };
  if (subPath === '/model') {
    // OpenCode 2.5.1 keeps the variant it gets, even an unknown one, and saves "default" when it gets none
    const { model } = JSON.parse(body);
    session.model = { ...model, variant: model.variant ?? 'default' };
  } else {
    const { directory } = JSON.parse(body);
    session.location = { directory };
    listConfigDocuments(directory);
  }
  fs.writeFileSync(sessionsPath, JSON.stringify(sessions));
  return null;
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

// What OpenCode 2.5.1 answers for a provider it does not know
function answerUnknownIntegration(providerId, method, connectKind, rawAttemptId) {
  if (method === 'POST' && connectKind === 'oauth' && !rawAttemptId) return new ErrorAnswer(500, SERVER_FAILURE);
  if (method === 'DELETE') return null;
  return integrationNotFound(providerId);
}

function describeIntegration(providerId) {
  const accountsPath = process.env.DEVAIM_FAKE_OPENCODE_ACCOUNTS;
  const accounts = accountsPath && fs.existsSync(accountsPath) ? readJson(accountsPath) : [];
  const connections = accounts.find((account) => account.id === providerId)?.connections ?? [];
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
    name: providerId,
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

function saveAccountConnection(providerId, connection) {
  const accountsPath = process.env.DEVAIM_FAKE_OPENCODE_ACCOUNTS;
  if (!accountsPath) return;
  const accounts = fs.existsSync(accountsPath) ? readJson(accountsPath) : [];
  const others = accounts.filter((account) => account.id !== providerId);
  const existing = accounts.find((account) => account.id === providerId);
  const nextConnections = [...(existing?.connections ?? []), connection];
  fs.writeFileSync(
    accountsPath,
    JSON.stringify([...others, { id: providerId, name: existing?.name ?? providerId, connections: nextConnections }]),
  );
}

// OpenCode 2.5.1 keeps the config of a folder. It sees an edit late, or never for a symlink, a secret file or a folder made
// again. The fake one never sees it, until it forgets the folder.
function listConfigDocuments(directory) {
  if (!fs.existsSync(directory)) return locationNotFound(directory);
  if (!loadedConfigs.has(directory)) loadedConfigs.set(directory, readConfigDocuments([GLOBAL_CONFIG_DIRECTORY, directory]));
  return loadedConfigs.get(directory);
}

// OpenCode 2.5.1 keeps the sign-ins that wait for the browser with the folder of their request, here always its own one
function forgetFolder(directory) {
  loadedConfigs.delete(directory);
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
