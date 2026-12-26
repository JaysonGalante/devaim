import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

// Typed in the terminal, it ends the turn of the agent. Any other line starts one, as does the first prompt.
const END_OF_TURN = 'end the turn';
const FIXTURES_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const args = process.argv.slice(2);
const sessionId = readFlagValue(args, '--session');
const prompt = readFlagValue(args, '--prompt');
const config = parseJson(process.env.OPENCODE_CONFIG_CONTENT) ?? {};
const effectiveModel = resolveEffectiveModel();
const eventListeners = [];

process.stdout.write('\x1b[1mopencode\x1b[0m  build agent · demo session\n\n');
process.stdout.write(`\x1b[36m>\x1b[0m ${prompt ?? args.at(-1) ?? ''}\n\n`);

if (process.env.DEVAIM_FAKE_OPENCODE_DESCRIBE_LAUNCH) {
  process.stdout.write(`Model: ${effectiveModel}\n`);
  const claudePath = formatHomePath(process.env.OPENCODE_CLAUDE_PATH || 'none');
  process.stdout.write(`Claude Code: ${claudePath}\n\n`);
}

if (prompt !== null) {
  recordPrompt(effectiveModel, prompt);
}

if (prompt !== null && isBlockedByPolicies(effectiveModel, config.policies)) {
  process.stdout.write(`ModelUnavailableError: Model unavailable: ${effectiveModel}\n`);
} else {
  process.stdout.write('Reading .devaim/brief.md and the issue…\nLooking at the code paths that send the invitations…\n');
}

await loadPlugins();
if (prompt !== null) sendEvent('session.execution.started');

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  process.stdout.write(`\x1b[36m>\x1b[0m ${line}\n`);
  sendEvent(line === END_OF_TURN ? 'session.execution.succeeded' : 'session.execution.started');
});

// Runs the plugins of devaim, as OpenCode does. A message that they queue shows as one that the user typed.
async function loadPlugins() {
  for (const url of config.plugins ?? []) {
    const { default: plugin } = await import(new URL('index.ts', `${url}/`).href);
    plugin.setup({
      location: { directory: process.cwd() },
      event: { subscribe: subscribeToEvents },
      session: {
        get: async ({ sessionID }) => ({ id: sessionID }),
        prompt: async ({ text }) => {
          process.stdout.write(`\x1b[36m>\x1b[0m ${text.replaceAll('\n', '\r\n')}\n`);
          return { id: 'msg_devaim' };
        },
      },
    });
  }
}

function subscribeToEvents({ types }) {
  return new ReadableStream({
    start(controller) {
      eventListeners.push((event) => {
        if (types.includes(event.type)) controller.enqueue(event);
      });
    },
  });
}

function sendEvent(type) {
  for (const listen of eventListeners) listen({ type, data: { sessionID: sessionId } });
}

function resolveEffectiveModel() {
  const session = sessionId ? findSession(sessionId) : null;
  if (session?.model) return formatSessionModel(session.model);
  if (process.env.DEVAIM_FAKE_OPENCODE_FREE_MODELS) {
    const [firstFree] = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIRECTORY, 'opencode-free-models.json'), 'utf8'));
    if (firstFree) return `${firstFree.providerID}/${firstFree.id}`;
  }
  return config.agents?.build?.model ?? 'none';
}

function findSession(id) {
  const sessionsPath = findSessionsPath();
  if (!fs.existsSync(sessionsPath)) return null;
  const sessions = JSON.parse(fs.readFileSync(sessionsPath, 'utf8'));
  return sessions.find((candidate) => candidate.id === id) ?? null;
}

function findSessionsPath() {
  if (process.env.DEVAIM_FAKE_OPENCODE_SESSIONS) return process.env.DEVAIM_FAKE_OPENCODE_SESSIONS;
  const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(dataHome, 'opencode', 'fake-sessions.json');
}

function formatSessionModel({ providerID, id, variant }) {
  return variant && variant !== 'default' ? `${providerID}/${id}#${variant}` : `${providerID}/${id}`;
}

function isBlockedByPolicies(modelRef, policies) {
  if (!modelRef || modelRef === 'none') return false;
  const providerId = modelRef.split('/')[0];
  let allowed = true;
  for (const policy of policies ?? []) {
    if (policy.action !== 'provider.use') continue;
    if (policy.resource === '*' || policy.resource === providerId) allowed = policy.effect === 'allow';
  }
  return !allowed;
}

function recordPrompt(model, promptText) {
  if (!process.env.DEVAIM_FAKE_OPENCODE_RECORD) return;
  fs.appendFileSync(process.env.DEVAIM_FAKE_OPENCODE_RECORD, `${JSON.stringify(['PROMPT', model, promptText])}\n`);
}

function readFlagValue(argv, flag) {
  const index = argv.indexOf(flag);
  return index >= 0 && index + 1 < argv.length ? argv[index + 1] : null;
}

function formatHomePath(filePath) {
  const home = process.env.HOME;
  return home && filePath.startsWith(`${home}/`) ? `~${filePath.slice(home.length)}` : filePath;
}

function parseJson(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
