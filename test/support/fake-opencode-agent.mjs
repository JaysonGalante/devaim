import fs from 'node:fs';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

// Long enough for a test to see the agent work.
const STEP_MS = 20;
const ANSWER = ['Do', 'ne.'];
const TOKENS = { input: 1000, output: 50, reasoning: 0, cache: { read: 0, write: 0 } };
const STOPPED_ERROR = { type: 'aborted', message: 'Step interrupted' };
const STREAM_HEADERS = { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform' };

// The words of a message that have the agent ask the user before it answers. A command can follow the first ones, after a colon.
const PERMISSION_WORDS = 'Ask for a permission';
const QUESTION_WORDS = 'Ask a question';
// The words of a message that have the agent say what devaim gave to its program.
const LAUNCH_WORDS = 'Describe the launch';
// The words of a message that have the run of the agent fail.
const FAILURE_WORDS = 'Fail now';
// The words of a message that have OpenCode say that its skills changed.
const SKILLS_WORDS = 'Change the skills';
const FAILURE = { type: 'provider', message: 'Quota exceeded' };
// The words of a message that have the agent write a long answer, so that a test can stop it.
const LONG_WORDS = 'Take your time';
// The words of a message that have a tool give a screenshot, before the agent answers.
const SCREENSHOT_WORDS = 'Take a screenshot';
const SCREENSHOT = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPwOjkFK2IYWhIAP69pwZC7ue8AAAAASUVORK5CYII=';
// The words of a message that have the agent change a line of a file, before it answers.
const EDIT_WORDS = 'Change the total';
const EDITED_FILE = 'src/total.ts';
const [LINE_BEFORE, LINE_AFTER] = ['export const total = 1;', 'export const total = 2;'];
// The words of a message that have the agent give some work to a sub-agent, before it answers.
const SUB_AGENT_WORDS = 'Ask a sub-agent';
const SUB_AGENT_WORK = 'Count the invitations.';
// The words of a message that have the agent give the steps of its work, before it answers.
const TODO_WORDS = 'Plan the work';
const TODO_STEPS = [
  { title: 'Read the count', status: 'done' },
  { title: 'Change the count', status: 'active' },
  { title: 'Run the tests', status: 'pending' },
];
const PLAN_APPROVAL_STEPS = [
  { title: 'Propose the plan', status: 'done' },
  { title: 'Get plan approval', status: 'active' },
  { title: 'Implement the approved plan', status: 'pending' },
];
// What follows these words in a message is what the agent answers.
const SAY_WORDS = 'Say: ';
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const LONG_ANSWER = Array.from({ length: 500 }, (_, index) => `word ${index} `);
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

function chooseWords(text) {
  if (text.includes(LONG_WORDS)) return LONG_ANSWER;
  if (text.includes(SAY_WORDS)) return [text.slice(text.indexOf(SAY_WORDS) + SAY_WORDS.length)];
  if (!text.includes(LAUNCH_WORDS)) return ANSWER;
  const claudePath = process.env.OPENCODE_CLAUDE_PATH?.replace(process.env.HOME ?? '', '~') ?? 'none';
  // The functional review says more of the launch.
  return [process.env.DEVAIM_FAKE_OPENCODE_LAUNCH?.replaceAll('\n', '\n\n') ?? `Claude Code: ${claudePath}`];
}

// As in OpenCode 2.5.1, a message keeps the content of its files.
function readFile({ uri, name, mention }) {
  const [, mime, data] = uri.match(/^data:([^;]+);base64,(.*)$/s) ?? [];
  const common = { ...(name && { name }), ...(mention && { mention }) };
  if (mime) return { data, mime, source: { type: 'inline' }, ...common };
  const filePath = fileURLToPath(uri);
  const isFolder = fs.statSync(filePath).isDirectory();
  const content = isFolder ? Buffer.from(fs.readdirSync(filePath).join('\n')) : fs.readFileSync(filePath);
  return {
    data: content.toString('base64'),
    mime: isFolder ? 'application/x-directory' : (IMAGE_TYPES[path.extname(filePath)] ?? 'text/plain'),
    source: { type: 'uri', uri },
    ...common,
  };
}

function describeSkill(id, knownSkills) {
  const { name = id, content = '' } = knownSkills.find((skill) => skill.id === id) ?? {};
  return { id, name, text: content };
}

// The agent of the fake OpenCode. It answers "Done." to each message, with the events and the messages of OpenCode 2.5.1.
export function createFakeAgent({ readSession, createSession, messagesPath, model }) {
  const followers = new Set();
  const inboxes = new Map();
  // The sessions that work, with whether the user stopped them.
  const runs = new Map();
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
    const current = { isStopped: false };
    runs.set(sessionID, current);
    send('session.execution.started', { sessionID });
    let outcome = 'succeeded';
    while (outcome === 'succeeded' && openInbox(sessionID).length > 0) {
      const texts = openInbox(sessionID).map(({ payload }) => payload.text);
      for (const { id, time, payload } of openInbox(sessionID).splice(0)) {
        saveMessage(sessionID, { id, time, ...payload, type: 'user' });
        send('session.inbox.delivered', { sessionID, inboxID: id });
      }
      const text = texts.join(' ');
      if (text.includes(FAILURE_WORDS)) {
        outcome = 'failed';
        break;
      }
      const goesOn = (await askUser(sessionID, text)) && !current.isStopped;
      if (goesOn) await answer(sessionID, current, chooseWords(text), text);
      if (!goesOn || current.isStopped) outcome = 'interrupted';
    }
    runs.delete(sessionID);
    const reason = outcome === 'interrupted' && { reason: 'user' };
    const error = outcome === 'failed' && { error: FAILURE };
    const created = send(`session.execution.${outcome}`, { sessionID, ...reason, ...error });
    saveMessage(sessionID, { id: createId('msg'), time: { created }, type: 'idle', outcome, ...error });
  };

  // Gives whether the agent goes on once the user has answered.
  const askUser = (sessionID, text) => {
    const { promise, resolve } = Promise.withResolvers();
    const asksForRead = text.includes('Ask for a read.');
    if (asksForRead || text.includes(PERMISSION_WORDS)) {
      const id = createId('per');
      requests.set(id, { sessionID, resolve });
      // OpenCode tells the whole call first, then asks about the pieces that its rules know.
      const command = text.split(`${PERMISSION_WORDS}: `)[1] ?? 'npm test';
      const messageID = createId('msg');
      const input = asksForRead ? { operation: 'file', value: 'README.md' } : { command };
      send('session.tool.called', { sessionID, assistantMessageID: messageID, id: 'call_1', input, executed: false });
      const source = { type: 'tool', messageID, id: 'call_1' };
      const permission = asksForRead
        ? { action: 'quick_prompt_read', resources: ['README.md'], save: [] }
        : { action: 'shell', resources: ['npm test'], save: ['npm *'] };
      send('permission.asked', { id, sessionID, ...permission, source }, { isDurable: false });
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

  // Gives the call as the message keeps it.
  const callTool = (step, { id, name, input, use }) => {
    const call = { ...step, id };
    const created = send('session.tool.input.started', { ...call, name });
    send('session.tool.called', { ...call, input, executed: false });
    const { content, metadata = {} } = use();
    const completed = send('session.tool.success', { ...call, content, metadata, executed: false });
    return { type: 'tool', id, name, time: { created, completed }, state: { status: 'completed', input, content, metadata } };
  };

  const TOOLS = {
    // As the tool of the plugin of devaim.
    [TODO_WORDS]: (_sessionID, asked) => ({
      id: 'call_todo',
      name: 'todo',
      input: { steps: asked.includes('Plan the work for approval') ? PLAN_APPROVAL_STEPS : TODO_STEPS },
      use: () => ({ content: [{ type: 'text', text: 'The user sees these steps.' }] }),
    }),
    [SCREENSHOT_WORDS]: () => ({
      id: 'call_shot',
      name: 'shot_screenshot',
      input: { page: 'home' },
      use: () => ({
        content: [
          { type: 'text', text: 'Here is the page.' },
          { type: 'file', uri: `data:image/png;base64,${SCREENSHOT}`, mime: 'image/png' },
        ],
      }),
    }),
    [EDIT_WORDS]: (sessionID) => ({
      id: 'call_edit',
      name: 'edit',
      input: { path: EDITED_FILE, oldString: LINE_BEFORE, newString: LINE_AFTER },
      use() {
        fs.writeFileSync(path.join(readSession(sessionID).location.directory, EDITED_FILE), `${LINE_AFTER}\n`);
        const patch = `--- ${EDITED_FILE}\n+++ ${EDITED_FILE}\n@@ -1,1 +1,1 @@\n-${LINE_BEFORE}\n+${LINE_AFTER}\n`;
        return {
          content: [{ type: 'text', text: `Edited ${EDITED_FILE} (1 replacement)` }],
          metadata: { files: [{ file: EDITED_FILE, patch, status: 'modified', additions: 1, deletions: 1 }] },
        };
      },
    }),
    // As in OpenCode 2.5.1, the sub-agent works in the background, in a session of its own.
    [SUB_AGENT_WORDS]: (sessionID) => ({
      id: 'call_sub_agent',
      name: 'subagent',
      input: { description: 'Count', prompt: SUB_AGENT_WORK, agent: 'explore' },
      use() {
        const { data: child } = createSession({ parentID: sessionID });
        give(child.id, { text: `You are a subagent spawned by another session.\n${SUB_AGENT_WORK}` });
        return {
          content: [{ type: 'text', text: 'The subagent is working in the background.' }],
          metadata: { sessionID: child.id, status: 'running' },
        };
      },
    }),
  };

  // Gives a session something to work on.
  const give = (sessionID, payload, { id = createId('msg'), delivery = 'steer' } = {}) => {
    const queued = openInbox(sessionID).find((message) => message.id === id);
    if (queued) return queued;
    const item = { type: 'user', payload, delivery };
    const created = send('session.inbox.enqueued', { sessionID, inboxID: id, item });
    const message = { id, sessionID, time: { created }, ...item };
    openInbox(sessionID).push(message);
    // OpenCode answers the call before the agent starts
    if (!runs.has(sessionID)) setImmediate(() => void run(sessionID));
    return message;
  };

  const answer = async (sessionID, current, words, asked) => {
    const step = { sessionID, assistantMessageID: createId('msg') };
    const session = readSession(sessionID);
    const used = { agent: session?.agent ?? 'build', model: session?.model ?? model };
    const created = send('session.step.started', { ...step, ...used, started: Date.now() });
    const calls = Object.entries(TOOLS).flatMap(([said, describe]) =>
      asked.includes(said) ? [callTool(step, describe(sessionID, asked))] : [],
    );
    const message = { id: step.assistantMessageID, time: { created }, type: 'assistant', ...used, content: calls };
    // As in OpenCode 2.5.1, what a tool gave is there at once: devaim can show it while the agent goes on.
    if (calls.length > 0) saveMessage(sessionID, message);
    send('session.text.started', { ...step, ordinal: 0 });
    let text = '';
    for (const delta of words) {
      await setTimeout(STEP_MS);
      if (current.isStopped) break;
      text += delta;
      send('session.text.delta', { ...step, ordinal: 0, delta }, { isDurable: false });
    }
    send('session.text.ended', { ...step, ordinal: 0, text });
    const completed = current.isStopped
      ? send('session.step.failed', { ...step, error: STOPPED_ERROR })
      : send('session.step.ended', { ...step, finish: 'stop', cost: 0, tokens: TOKENS });
    saveMessage(sessionID, {
      ...message,
      time: { created, completed },
      content: [...calls, { type: 'text', text }],
      finish: current.isStopped ? 'error' : 'stop',
      cost: 0,
      tokens: TOKENS,
      ...(current.isStopped && { error: STOPPED_ERROR }),
    });
  };

  const readMessages = () => (fs.existsSync(messagesPath) ? JSON.parse(fs.readFileSync(messagesPath, 'utf8')) : {});
  const saveMessage = (sessionID, message) => {
    const messages = readMessages();
    messages[sessionID] = [...(messages[sessionID] ?? []).filter(({ id }) => id !== message.id), message];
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

    prompt,

    tellSwitch: (sessionID, data) => void send('session.agent.selected', { sessionID, ...data }),

    // As in OpenCode 2.5.1, a refusal stops the agent, unless it has a reason that the agent can read.
    replyToPermission: (sessionID, requestID, { decision, message }) =>
      closeRequest(sessionID, requestID, decision !== 'reject' || Boolean(message), 'permission.replied', { requestID, reply: decision }),
    replyToForm: (sessionID, id, { answer }) => closeRequest(sessionID, id, true, 'form.replied', { id, answer }),
    cancelForm: (sessionID, id) => closeRequest(sessionID, id, false, 'form.cancelled', { id }),

    // As in OpenCode 2.5.1, a stop drops the permission that waits without an event, and cancels a question with one.
    async interrupt(sessionID, { resume }) {
      const current = runs.get(sessionID);
      if (process.env.DEVAIM_FAKE_OPENCODE_IGNORES_STOP) return { interrupted: true };
      if (current) {
        current.isStopped = true;
        for (const [id, request] of [...requests].filter(([, one]) => one.sessionID === sessionID)) {
          if (id.startsWith('frm')) closeRequest(sessionID, id, false, 'form.cancelled', { id });
          requests.delete(id);
          request.resolve(false);
        }
        while (runs.has(sessionID)) await setTimeout(1);
      }
      if (resume && openInbox(sessionID).length > 0) setImmediate(() => void run(sessionID));
      return { interrupted: Boolean(current) };
    },

    cancelMessage(sessionID, inboxID) {
      const inbox = openInbox(sessionID);
      const index = inbox.findIndex(({ id }) => id === inboxID);
      if (index < 0) return;
      inbox.splice(index, 1);
      send('session.inbox.cancelled', { sessionID, inboxID });
    },

    listInbox: (sessionID) => ({ data: openInbox(sessionID) }),

    findMessage: (sessionID, messageID) => (readMessages()[sessionID] ?? []).find(({ id }) => id === messageID),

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

  function prompt(sessionID, { id, delivery, text, files, skills, metadata }, knownSkills = []) {
    if (process.env.DEVAIM_FAKE_OPENCODE_LOSES_EVENTS) for (const response of followers) response.end();
    const payload = {
      text,
      ...(files && { files: files.map(readFile) }),
      ...(skills && { skills: skills.map(({ id, mention }) => ({ ...describeSkill(id, knownSkills), ...(mention && { mention }) })) }),
      ...(metadata && { metadata }),
    };
    if (text.includes(SKILLS_WORDS)) send('skill.updated', {}, { isDurable: false });
    return { data: give(sessionID, payload, { id, delivery }) };
  }
}
