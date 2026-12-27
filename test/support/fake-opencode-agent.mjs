import fs from 'node:fs';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';

// Long enough for a test to see the agent work.
const STEP_MS = 20;
const ANSWER = ['Do', 'ne.'];
const TOKENS = { input: 1000, output: 50, reasoning: 0, cache: { read: 0, write: 0 } };
const STREAM_HEADERS = { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform' };

// The words of a message that have the agent ask the user before it answers.
const PERMISSION_WORDS = 'Ask for a permission';
const QUESTION_WORDS = 'Ask a question';
const QUESTION_FIELDS = [
  {
    key: 'q0',
    title: 'Total',
    description: 'Which total do you mean?',
    type: 'string',
    options: [
      { value: 'Sent', label: 'Sent', description: 'The invitations sent' },
      { value: 'Accepted', label: 'Accepted', description: 'The invitations accepted' },
    ],
    custom: true,
  },
];

// The agent of the fake OpenCode. It answers "Done." to each message, with the events and the messages of OpenCode 2.5.1.
export function createFakeAgent({ readSession, messagesPath, model }) {
  const followers = new Set();
  const inboxes = new Map();
  const runningSessions = new Set();
  // What waits for the user, by id: its session, and what goes on with whether the agent does.
  const requests = new Map();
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
    let outcome = 'succeeded';
    while (outcome === 'succeeded' && openInbox(sessionID).length > 0) {
      const texts = openInbox(sessionID).map(({ payload }) => payload.text);
      for (const { id, time, payload } of openInbox(sessionID).splice(0)) {
        saveMessage(sessionID, { id, time, ...payload, type: 'user' });
        send('session.inbox.delivered', { sessionID, inboxID: id });
      }
      if (await askUser(sessionID, texts.join(' '))) await answer(sessionID);
      else outcome = 'interrupted';
    }
    runningSessions.delete(sessionID);
    const reason = outcome === 'interrupted' && { reason: 'user' };
    const created = send(`session.execution.${outcome}`, { sessionID, ...reason });
    saveMessage(sessionID, { id: createId('msg'), time: { created }, type: 'idle', outcome });
  };

  // Gives whether the agent goes on once the user has answered.
  const askUser = (sessionID, text) => {
    const { promise, resolve } = Promise.withResolvers();
    if (text.includes(PERMISSION_WORDS)) {
      const id = createId('per');
      requests.set(id, { sessionID, resolve });
      send('permission.asked', { id, sessionID, action: 'shell', resources: ['npm test'], save: ['npm *'] }, { isDurable: false });
      return promise;
    }
    if (text.includes(QUESTION_WORDS)) {
      const id = createId('frm');
      requests.set(id, { sessionID, resolve });
      send('form.created', { form: { id, sessionID, title: 'Questions', fields: QUESTION_FIELDS } }, { isDurable: false });
      return promise;
    }
    return true;
  };

  // Gives false when nothing with this id waits in the session.
  const closeRequest = (sessionID, id, goesOn, type, data) => {
    const request = requests.get(id);
    if (request?.sessionID !== sessionID) return false;
    requests.delete(id);
    send(type, { sessionID, ...data }, { isDurable: false });
    request.resolve(goesOn);
    return true;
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

    // As in OpenCode 2.5.1, a refusal stops the agent, unless it has a reason that the agent can read.
    replyToPermission: (sessionID, requestID, { decision, message }) =>
      closeRequest(sessionID, requestID, decision !== 'reject' || Boolean(message), 'permission.replied', { requestID, reply: decision }),
    replyToForm: (sessionID, id, { answer }) => closeRequest(sessionID, id, true, 'form.replied', { id, answer }),
    cancelForm: (sessionID, id) => closeRequest(sessionID, id, false, 'form.cancelled', { id }),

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
