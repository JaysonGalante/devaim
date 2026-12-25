import { AGENT_INBOX_VARIABLE, ANSWER_EXTENSION, MESSAGE_EXTENSION, NO_SESSION_ERROR, TAKEN_EXTENSION } from '../domain/agent-message.ts';
import { writeOpencodePlugin } from './opencode-plugin.ts';

const READ_INTERVAL_MS = 250;

// Writes the plugin that takes the messages of devaim inside the agent of a project (domain/agent-message.ts).
export function writeAgentMessagePlugin(pluginDirectory: string): string {
  return writeOpencodePlugin(pluginDirectory, buildAgentMessagePluginSource());
}

function buildAgentMessagePluginSource(): string {
  return `import fs from 'node:fs';
import path from 'node:path';

const inbox = process.env[${JSON.stringify(AGENT_INBOX_VARIABLE)}];
const owner = String(process.pid);
// OpenCode loads a copy of this module for each folder it opens. They all follow the same user, so they share this:
// - sessionId: the session that the user wrote in last
// - waiting: the messages that OpenCode keeps until the agent can read them, by id
// - sentIds: the ids of those that devaim sent
const state = (globalThis['devaim.agent-messages:' + inbox] ??= {
  sessionId: null,
  waiting: new Map(),
  sentIds: new Set(),
});

const REACTIONS = {
  // The user, devaim or OpenCode itself wrote in a session, such as OpenCode once a command of the background ends.
  'session.inbox.enqueued': async (ctx, { sessionID, inboxID, item }) => {
    if (item.type !== 'user') return;
    state.waiting.set(inboxID, { id: inboxID, sessionID, text: item.payload.text });
    const session = await findSession(ctx, sessionID);
    // The session of a sub-agent has a parent.
    if (session && !session.parentID) state.sessionId = sessionID;
  },
  'session.inbox.delivered': forgetWaiting,
  // The user took the message back, such as with /undo.
  'session.inbox.cancelled': forgetWaiting,
  // The user stopped the agent, such as by refusing a permission or dismissing a question. The message of devaim can still
  // wait then. The same message, queued again, starts the agent.
  'session.execution.interrupted': async (ctx, { sessionID, reason }) => {
    if (reason !== 'user') return;
    const message = [...state.waiting.values()].find((one) => one.sessionID === sessionID && state.sentIds.has(one.id));
    if (!message) return;
    // The copies of the other folders see the refusal too: only one queues the message.
    state.sentIds.delete(message.id);
    await ctx.session.prompt(message);
  },
};

export default {
  id: 'devaim.agent-messages',
  setup(ctx) {
    if (!inbox) return () => {};
    claimInbox();
    const subscription = new AbortController();
    followSessions(ctx, subscription.signal).catch(() => {});
    const timer = setInterval(() => takeMessages(ctx), ${READ_INTERVAL_MS});
    return () => {
      subscription.abort();
      clearInterval(timer);
    };
  },
};

// An OpenCode that the agent runs in its shell gets the same config and the same inbox. The messages are not for it: the
// first process that opens the inbox owns it.
function claimInbox() {
  try {
    fs.writeFileSync(path.join(inbox, 'owner'), owner, { flag: 'wx' });
  } catch {}
}

async function followSessions(ctx, signal) {
  for await (const { type, data } of ctx.event.subscribe({ types: Object.keys(REACTIONS), signal })) {
    try {
      await REACTIONS[type]?.(ctx, data);
    } catch {}
  }
}

function forgetWaiting(ctx, { inboxID }) {
  state.waiting.delete(inboxID);
}

function findSession(ctx, sessionID) {
  return ctx.session.get({ sessionID }).catch(() => null);
}

function takeMessages(ctx) {
  let names = [];
  try {
    if (fs.readFileSync(path.join(inbox, 'owner'), 'utf8') === owner) names = fs.readdirSync(inbox);
  } catch {}
  for (const name of names) {
    if (name.endsWith(${JSON.stringify(MESSAGE_EXTENSION)})) void takeMessage(ctx, path.join(inbox, path.basename(name, ${JSON.stringify(MESSAGE_EXTENSION)})));
  }
}

async function takeMessage(ctx, file) {
  try {
    fs.renameSync(file + ${JSON.stringify(MESSAGE_EXTENSION)}, file + ${JSON.stringify(TAKEN_EXTENSION)});
  } catch {
    // devaim took it back, or the copy of another folder takes it.
    return;
  }
  const error = await queueMessage(ctx, file + ${JSON.stringify(TAKEN_EXTENSION)});
  try {
    fs.writeFileSync(file + '.tmp', JSON.stringify({ error }));
    fs.renameSync(file + '.tmp', file + ${JSON.stringify(ANSWER_EXTENSION)});
  } catch {}
}

async function queueMessage(ctx, messageFile) {
  try {
    const { sessionId, text } = JSON.parse(fs.readFileSync(messageFile, 'utf8'));
    // The user can have deleted the session that they wrote in last.
    const isLastSessionThere = state.sessionId !== null && (await findSession(ctx, state.sessionId)) !== null;
    const sessionID = isLastSessionThere ? state.sessionId : sessionId;
    if (!sessionID) return ${JSON.stringify(NO_SESSION_ERROR)};
    const { id } = await ctx.session.prompt({ sessionID, text });
    state.sentIds.add(id);
    return null;
  } catch (error) {
    return String(error?.message || error);
  }
}
`;
}
