import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const PLUGINS_DELAY_MS = 300;
const LATE_MODELS_DELAY_MS = 700;
const PLUGINS = [{ id: 'opencode.models.dev', source: { type: 'builtin' }, features: { server: true }, state: { status: 'active' } }];
const AUTHORIZATION = `Basic ${Buffer.from(`opencode:${process.env.OPENCODE_PASSWORD ?? ''}`).toString('base64')}`;
const GLOBAL_CONFIG_PATH = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'opencode', 'opencode.json');
const startedAt = Date.now();

const SESSION_ROUTE = /^(GET|POST) \/api\/session\/([^/]+)(\/model)?$/;

const ROUTES = {
  'GET /api/plugin': () => ({ location: { directory: process.cwd() }, data: hasWaited(PLUGINS_DELAY_MS) ? PLUGINS : [] }),
  'GET /api/model': () => ({ location: { directory: process.cwd() }, data: listModels() }),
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
    const answer = ROUTES[route] ?? answerSessionRoute(route, body);
    if (request.headers.authorization !== AUTHORIZATION) response.writeHead(401).end();
    else if (answer === undefined) response.writeHead(404).end();
    else if (answer === null) response.writeHead(204).end();
    else
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(typeof answer === 'function' ? answer() : answer));
  });
});
server.listen(0, '127.0.0.1', () => process.stdout.write(`${JSON.stringify({ url: `http://127.0.0.1:${server.address().port}` })}\n`));
process.stdin.on('end', () => process.exit(0)).resume();

function listModels() {
  const models = readJson(path.join(FIXTURES_DIRECTORY, 'opencode-models.json'));
  return hasWaited(LATE_MODELS_DELAY_MS) ? models : models.slice(0, 1);
}

function answerSessionRoute(route, body) {
  const [, method, sessionId, modelPath] = route.match(SESSION_ROUTE) ?? [];
  const sessionsPath = process.env.DEVAIM_FAKE_OPENCODE_SESSIONS;
  if (!sessionId || !sessionsPath || !fs.existsSync(sessionsPath)) return undefined;
  const sessions = readJson(sessionsPath);
  const session = sessions.find((candidate) => candidate.id === decodeURIComponent(sessionId));
  if (!session) return undefined;
  if (method === 'GET' && !modelPath) return { data: session };
  if (method !== 'POST' || !modelPath) return undefined;
  session.model = JSON.parse(body).model;
  fs.writeFileSync(sessionsPath, JSON.stringify(sessions));
  return null;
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
  if (!process.env.DEVAIM_FAKE_OPENCODE_RECORD || route === 'GET /api/plugin' || route === 'GET /api/model') return;
  fs.appendFileSync(process.env.DEVAIM_FAKE_OPENCODE_RECORD, `${JSON.stringify([...route.split(' '), ...(body ? [body] : [])])}\n`);
}
