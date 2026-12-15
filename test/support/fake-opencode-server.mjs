import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const PLUGINS_DELAY_MS = 300;
const LATE_MODELS_DELAY_MS = 700;
const CLAUDE_AGENT_ID = 'claude-agent';
const CLAUDE_PROBE_DELAY_MS = Number(process.env.DEVAIM_FAKE_CLAUDE_PROBE_DELAY_MS ?? 1500);
const CLAUDE_MISSING = 'Claude Code is not installed. Install it, then run `claude auth login`.';
const CLAUDE_SIGNED_OUT = 'Claude Code is not logged in. Run `claude auth login` in a terminal.';
const PLUGINS = [{ id: 'opencode.models.dev', source: { type: 'builtin' }, features: { server: true }, state: { status: 'active' } }];
const AUTHORIZATION = `Basic ${Buffer.from(`opencode:${process.env.OPENCODE_PASSWORD ?? ''}`).toString('base64')}`;
const GLOBAL_CONFIG_PATH = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'opencode', 'opencode.json');
const DENIED_PROVIDER_IDS = listDeniedProviderIds();
const startedAt = Date.now();
let claudeConnectedAt = null;
let claudeProblem;

const SESSION_ROUTE = /^(GET|POST) \/api\/session\/([^/]+)(\/(?:model|move))?$/;
const POLLED_ROUTES = new Set(['GET /api/plugin', 'GET /api/model', `GET /api/integration/${CLAUDE_AGENT_ID}`]);

const ROUTES = {
  'GET /api/plugin': () => ({ location: { directory: process.cwd() }, data: hasWaited(PLUGINS_DELAY_MS) ? PLUGINS : [] }),
  'GET /api/model': () => ({
    location: { directory: process.cwd() },
    data: [...listModels(), ...listClaudeAgentModels(), ...listFreeModels()].filter((model) => !DENIED_PROVIDER_IDS.has(model.providerID)),
  }),
  [`GET /api/integration/${CLAUDE_AGENT_ID}`]: () => ({ location: { directory: process.cwd() }, data: describeClaudeAgentIntegration() }),
  [`POST /api/integration/${CLAUDE_AGENT_ID}/connect/external`]: () => connectClaudeAgent(),
  'GET /api/config': () =>
    fs.existsSync(GLOBAL_CONFIG_PATH)
      ? [{ type: 'document', path: GLOBAL_CONFIG_PATH, info: normalizeConfig(readJson(GLOBAL_CONFIG_PATH)) }]
      : [],
};

const server = http.createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    const route = `${request.method} ${new URL(request.url ?? '/', 'http://127.0.0.1').pathname}`;
    recordRequest(route, body);
    if (route === process.env.DEVAIM_FAKE_OPENCODE_STALLED_ROUTE) return;
    const answer = route in ROUTES ? ROUTES[route]() : answerSessionRoute(route, body);
    if (request.headers.authorization !== AUTHORIZATION) response.writeHead(401).end();
    else if (answer === undefined) response.writeHead(404).end();
    else if (answer === null) response.writeHead(204).end();
    else response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
  });
});
server.listen(0, '127.0.0.1', () => process.stdout.write(`${JSON.stringify({ url: `http://127.0.0.1:${server.address().port}` })}\n`));
process.stdin.on('end', () => process.exit(0)).resume();

function listModels() {
  const models = readJson(path.join(FIXTURES_DIRECTORY, 'opencode-models.json'));
  return hasWaited(LATE_MODELS_DELAY_MS) ? models : models.slice(0, 1);
}

function listClaudeAgentModels() {
  if (findClaudeAgentConnections().length === 0) return [];
  if (claudeConnectedAt !== null && (!hasProbedClaudeCode() || probeClaudeCode())) return [];
  return readJson(path.join(FIXTURES_DIRECTORY, 'opencode-claude-agent-models.json'));
}

function listFreeModels() {
  const areFreeModelsDisabled = ['1', 'true'].includes(process.env.OPENCODE_DISABLE_FREE_MODELS?.toLowerCase() ?? '');
  if (!process.env.DEVAIM_FAKE_OPENCODE_FREE_MODELS || areFreeModelsDisabled) return [];
  return readJson(path.join(FIXTURES_DIRECTORY, 'opencode-free-models.json'));
}

function listDeniedProviderIds() {
  const { policies = [] } = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT || '{}');
  return new Set(
    policies.filter((policy) => policy.action === 'provider.use' && policy.effect === 'deny').map((policy) => policy.resource),
  );
}

function describeClaudeAgentIntegration() {
  if (!hasWaited(PLUGINS_DELAY_MS)) return undefined;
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
  if (!hasWaited(PLUGINS_DELAY_MS)) return undefined;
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

function answerSessionRoute(route, body) {
  const [, method, sessionId, subPath] = route.match(SESSION_ROUTE) ?? [];
  const sessionsPath = process.env.DEVAIM_FAKE_OPENCODE_SESSIONS;
  if (!sessionId || !sessionsPath || !fs.existsSync(sessionsPath)) return undefined;
  const sessions = readJson(sessionsPath);
  const session = sessions.find((candidate) => candidate.id === decodeURIComponent(sessionId));
  if (!session) return undefined;
  if (method === 'GET' && !subPath) return { data: session };
  if (method !== 'POST') return undefined;
  if (subPath === '/model') {
    session.model = JSON.parse(body).model;
    fs.writeFileSync(sessionsPath, JSON.stringify(sessions));
    return null;
  }
  if (subPath === '/move') {
    session.directory = JSON.parse(body).directory;
    fs.writeFileSync(sessionsPath, JSON.stringify(sessions));
    return null;
  }
  return undefined;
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
