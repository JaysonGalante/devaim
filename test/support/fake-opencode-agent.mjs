import fs from 'node:fs';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';

// Long enough for a test to see the agent work.
const STEP_MS = 20;
const ANSWER = ['Do', 'ne.'];
const TOKENS = { input: 1000, output: 50, reasoning: 0, cache: { read: 0, write: 0 } };
const STREAM_HEADERS = { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform' };

// The agent of the fake OpenCode. It answers "Done." to each message, with the events and the messages of OpenCode 2.5.1.
export function createFakeAgent({ readSession, messagesPath, model }) {
  const followers = new Set();
  const inboxes = new Map();
  const runningSessions = new Set();
  let idCount = 0;
  let sequence = 0;

  const createId = (prefix) => `${prefix}_fake${Date.now()}${String((idCount += 1)).padStart(6, '0')}`;
  const openInbox = (sessionID) => inboxes.get(sessionID) ?? inboxes.set(sessionID, []).get(sessionID);
  // Gives the time of the event, which the messages keep too.
  const send = (type, data, { isDurable = true } = {}) => {
    const created = Date.now();
    const durable = isDurable && { durable: { aggregateID: data.sessionID, seq: (sequence += 1), version: 1 } };
    writeToFollowers({ id: createId('evt'), created, type, ...durable, data });
    return created;
  };
  const writeToFollowers = (event) => {
    for (const response of followers) response.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  // The agent reads all that waits before each step, and works until nothing waits.
  const run = async (sessionID) => {
    runningSessions.add(sessionID);
    send('session.execution.started', { sessionID });
    while (openInbox(sessionID).length > 0) {
      for (const { id, time, payload } of openInbox(sessionID).splice(0)) {
        saveMessage(sessionID, { id, time, ...payload, type: 'user' });
        send('session.inbox.delivered', { sessionID, inboxID: id });
      }
      await answer(sessionID);
    }
    runningSessions.delete(sessionID);
    const created = send('session.execution.succeeded', { sessionID });
    saveMessage(sessionID, { id: createId('msg'), time: { created }, type: 'idle', outcome: 'succeeded' });
  };

  const answer = async (sessionID) => {
    const step = { sessionID, assistantMessageID: createId('msg') };
    const used = { agent: 'build', model: readSession(sessionID)?.model ?? model };
    const created = send('session.step.started', { ...step, ...used, started: Date.now() });
    send('session.text.started', { ...step, ordinal: 0 });
    for (const delta of ANSWER) {
      await setTimeout(STEP_MS);
      send('session.text.delta', { ...step, ordinal: 0, delta }, { isDurable: false });
    }
    const text = ANSWER.join('');
    send('session.text.ended', { ...step, ordinal: 0, text });
    const completed = send('session.step.ended', { ...step, finish: 'stop', cost: 0, tokens: TOKENS });
    saveMessage(sessionID, {
      id: step.assistantMessageID,
      time: { created, completed },
      type: 'assistant',
      ...used,
      content: [{ type: 'text', text }],
      finish: 'stop',
      cost: 0,
      tokens: TOKENS,
    });
  };

  const readMessages = () => (fs.existsSync(messagesPath) ? JSON.parse(fs.readFileSync(messagesPath, 'utf8')) : {});
  const saveMessage = (sessionID, message) => {
    const messages = readMessages();
    messages[sessionID] = [...(messages[sessionID] ?? []), message];
    fs.mkdirSync(path.dirname(messagesPath), { recursive: true });
    fs.writeFileSync(messagesPath, JSON.stringify(messages));
  };

  return {
    follow(response) {
      response.writeHead(200, STREAM_HEADERS);
      response.write(
        `data: ${JSON.stringify({ id: createId('evt'), type: 'server.connected', data: { stream: createId('stream') } })}\n\n`,
      );
      followers.add(response);
      response.on('close', () => followers.delete(response));
    },

    prompt(sessionID, { text }) {
      if (process.env.DEVAIM_FAKE_OPENCODE_LOSES_EVENTS) for (const response of followers) response.end();
      const item = { type: 'user', payload: { text }, delivery: 'steer' };
      const id = createId('msg');
      const created = send('session.inbox.enqueued', { sessionID, inboxID: id, item });
      const message = { id, sessionID, time: { created }, ...item };
      openInbox(sessionID).push(message);
      // OpenCode answers the call before the agent starts
      if (!runningSessions.has(sessionID)) setImmediate(() => void run(sessionID));
      return { data: message };
    },

    listInbox: (sessionID) => ({ data: openInbox(sessionID) }),

    // As in OpenCode 2.5.1, a cursor holds its order, and the last page gives one too, to an empty page.
    listMessages(sessionID, query) {
      const cursor = query.get('cursor') && JSON.parse(Buffer.from(query.get('cursor'), 'base64url').toString());
      const order = cursor?.order ?? query.get('order') ?? 'desc';
      const messages = (readMessages()[sessionID] ?? []).slice();
      if (order === 'desc') messages.reverse();
      const start = cursor ? messages.findIndex(({ id }) => id === cursor.id) + 1 : 0;
      const data = messages.slice(start, start + Number(query.get('limit') ?? 50));
      const next = data.length > 0 ? Buffer.from(JSON.stringify({ id: data.at(-1).id, order })).toString('base64url') : null;
      return { data, cursor: { next } };
    },
  };
}
