import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { createPtySessions } from '#main/terminals/infrastructure/pty-sessions.ts';
import { itParam } from '#test-support/it-param.ts';
import { BUNDLED_OPENCODE, buildHomeVariables } from '#test-support/opencode-api-spec.ts';
import { startStubModel } from '#test-support/stub-model.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createTestOpencode } from '#test-support/test-opencode.ts';
import type { AgentActivity } from '#shared/agent-activity.ts';
import { ACTIVITY_FILE_VARIABLE } from '../../domain/activity-file.ts';
import { parseAgentEvent } from '../../domain/agent-event.ts';
import { buildOpencodeArgs } from '../../domain/opencode-command.ts';
import { createAgentInbox } from '../agent-inbox.ts';
import { writeOpencodePlugin } from '../opencode-plugin.ts';

const PROJECT_ID = 'project-1';
const COMMAND_PROMPT = 'Run the command.';
const QUESTION_PROMPT = 'Ask me.';
const QUESTION = 'Which total do you mean?';
const SUB_AGENT_PROMPT = 'Ask a sub-agent.';
const SUB_AGENT_TASK = 'Count the invitations.';
const SUB_AGENT_COMMAND_PROMPT = 'Have a sub-agent run the command.';
// OpenCode writes it before the prompt of each sub-agent.
const SUB_AGENT_PREFACE = 'You are a subagent spawned by another session.\n';
// It ends as a file that OpenCode suggests while the user types. Typed in the terminal, the Enter key would pick the file.
const MESSAGE = 'Fix the count.\n\n1. src/count.ts, line 3: use the total\n2. See @src';
const PERMISSION = 'Allow once';
const ENTER_KEY = '\r';
const ESCAPE_KEY = '\x1b';
const STEP_TIMEOUT_MS = 30_000;
// More than the plugins take to write what the same event tells them.
const SEVERAL_WRITES_MS = 500;
const TEST_TIMEOUT_MS = 90_000;

describe('the events of the agent, in the bundled OpenCode', () => {
  it('tell devaim that the agent ended its turn', { timeout: TEST_TIMEOUT_MS }, async () => {
    const { sessionId, readEvent } = await startAgent({ firstPrompt: 'Say hello.' });

    await waitUntil('the plugin writes an event', () => readEvent() !== null);

    const event = readEvent();
    assert.deepEqual({ type: event?.type, sessionId: event?.sessionId }, { type: 'idle', sessionId });
  });
});

describe('the messages of devaim, in the bundled OpenCode', () => {
  itParam(
    'wait while the agent asks for something, then arrive whole once the user ${value.label}',
    [
      { label: 'allows the command', firstPrompt: COMMAND_PROMPT, asked: PERMISSION, key: ENTER_KEY, hasRun: true },
      { label: 'refuses the command', firstPrompt: COMMAND_PROMPT, asked: PERMISSION, key: ESCAPE_KEY, hasRun: false },
      { label: 'dismisses the question', firstPrompt: QUESTION_PROMPT, asked: QUESTION, key: ESCAPE_KEY, hasRun: false },
    ],
    async ({ firstPrompt, asked, key, hasRun }) => {
      const { inbox, sessionId, terminal, ranFile, model } = await startAgent({ firstPrompt });
      await terminal.waitFor(asked);

      await inbox.send(PROJECT_ID, { sessionId, text: MESSAGE });
      await setTimeout(1000);
      const whileAsked = { hasRun: fs.existsSync(ranFile), hasArrived: model.userTexts.includes(MESSAGE) };
      terminal.press(key);
      await waitUntil('the message arrives', () => model.userTexts.includes(MESSAGE));

      assert.deepEqual(
        {
          whileAsked,
          onceAnswered: { hasRun: fs.existsSync(ranFile), arrivals: model.userTexts.filter((text) => text === MESSAGE).length },
        },
        { whileAsked: { hasRun: false, hasArrived: false }, onceAnswered: { hasRun, arrivals: 1 } },
      );
    },
    { timeout: TEST_TIMEOUT_MS },
  );

  it('go to the session that the user wrote in last, not to the one of the project', { timeout: TEST_TIMEOUT_MS }, async () => {
    const { inbox, createSession, terminal, model } = await startAgent();
    const idleSessionId = await createSession();
    await terminal.waitFor(PERMISSION);

    await inbox.send(PROJECT_ID, { sessionId: idleSessionId, text: MESSAGE });
    await setTimeout(1000);
    // An idle session would have answered at once.
    const hasArrivedWhileAsked = model.userTexts.includes(MESSAGE);
    terminal.press(ENTER_KEY);
    await waitUntil('the message arrives', () => model.userTexts.includes(MESSAGE));

    assert.equal(hasArrivedWhileAsked, false);
  });

  it('start an agent that waits for the user', { timeout: TEST_TIMEOUT_MS }, async () => {
    const { inbox, sessionId, model } = await startAgent({ firstPrompt: 'Say hello.' });
    await waitUntil('the agent reads its first prompt', () => model.userTexts.includes('Say hello.'));

    await inbox.send(PROJECT_ID, { sessionId, text: MESSAGE });

    await waitUntil('the message arrives', () => model.userTexts.includes(MESSAGE));
  });
});

describe('the activity of an agent, in the bundled OpenCode', () => {
  it('goes on while a sub-agent works, although the agent itself has ended its turn', { timeout: TEST_TIMEOUT_MS }, async () => {
    const subAgent = Promise.withResolvers<void>();
    const { sessionId, model, listEnds, isWorking } = await startAgent({
      firstPrompt: SUB_AGENT_PROMPT,
      waitToAnswer: async (text) => (text.includes(SUB_AGENT_TASK) ? subAgent.promise : undefined),
    });
    await waitUntil('the sub-agent works', () => model.userTexts.some((text) => text.includes(SUB_AGENT_TASK)));
    await waitUntil('the agent ends its turn', () => listEnds(sessionId).length > 0);
    await setTimeout(SEVERAL_WRITES_MS);

    const isWorkingWithSubAgent = isWorking();
    subAgent.resolve();
    await waitUntil('the agent reads the answer of the sub-agent', () =>
      model.userTexts.some((text) => text.includes('background-result')),
    );
    await waitUntil('the agent is done', () => !isWorking());

    assert.equal(isWorkingWithSubAgent, true);
  });

  it('ends with the answer of the agent, and starts again once the user writes', { timeout: TEST_TIMEOUT_MS }, async () => {
    const answer = Promise.withResolvers<void>();
    const { model, terminal, isWorking } = await startAgent({
      firstPrompt: 'Say hello.',
      waitToAnswer: async (text) => (text === 'Go on.' ? answer.promise : undefined),
    });
    await waitUntil('the agent is done', () => !isWorking());

    terminal.press('Go on.');
    await setTimeout(SEVERAL_WRITES_MS);
    terminal.press(ENTER_KEY);
    await waitUntil('the message arrives', () => model.userTexts.includes('Go on.'));

    await waitUntil('the agent works again', isWorking);
    answer.resolve();
    await waitUntil('the agent is done again', () => !isWorking());
  });

  itParam(
    'says that it waits for the user, until the user ${value.label}',
    [
      { label: 'allows the command', firstPrompt: COMMAND_PROMPT, asked: PERMISSION, key: ENTER_KEY, end: 'succeeded' },
      { label: 'refuses the command', firstPrompt: COMMAND_PROMPT, asked: PERMISSION, key: ESCAPE_KEY, end: 'interrupted' },
      { label: 'answers the question', firstPrompt: QUESTION_PROMPT, asked: QUESTION, key: ENTER_KEY, end: 'succeeded' },
      { label: 'dismisses the question', firstPrompt: QUESTION_PROMPT, asked: QUESTION, key: ESCAPE_KEY, end: 'interrupted' },
      {
        label: 'allows the command of a sub-agent',
        firstPrompt: SUB_AGENT_COMMAND_PROMPT,
        asked: PERMISSION,
        key: ENTER_KEY,
        end: 'succeeded',
      },
    ],
    async ({ firstPrompt, asked, key, end }) => {
      const { sessionId, terminal, isWorking, isWaitingForUser, listEnds } = await startAgent({ firstPrompt });
      await terminal.waitFor(asked);
      await waitUntil('the agent waits for the user', isWaitingForUser);
      const isWorkingWhileItWaits = isWorking();

      terminal.press(key);

      await waitUntil('the agent waits no more', () => !isWaitingForUser());
      await waitUntil('the agent is done', () => !isWorking());
      await waitUntil('the turn ends', () => listEnds(sessionId).at(-1) === end);
      assert.equal(isWorkingWhileItWaits, true);
    },
    { timeout: TEST_TIMEOUT_MS },
  );
});

// The agent of a project as devaim starts it, on a model that runs a command, asks a question or starts a sub-agent when a
// prompt says so.
async function startAgent({
  firstPrompt = COMMAND_PROMPT,
  waitToAnswer,
}: { firstPrompt?: string; waitToAnswer?: (text: string) => Promise<void> } = {}) {
  const home = createTemporaryDirectory();
  const worktreePath = path.join(home, 'worktree');
  const ranFile = path.join(home, 'ran');
  fs.mkdirSync(path.join(worktreePath, '.devaim'), { recursive: true });
  const options = [
    { label: 'Sent', description: 'The invitations sent' },
    { label: 'Accepted', description: 'The invitations accepted' },
  ];
  const runCommand = { tool: 'shell', input: { command: `touch ${ranFile}`, description: 'Run a command' } };
  const model = await startStubModel({
    toolCalls: [
      { text: COMMAND_PROMPT, ...runCommand },
      { text: `${SUB_AGENT_PREFACE}${COMMAND_PROMPT}`, ...runCommand },
      { text: QUESTION_PROMPT, tool: 'question', input: { questions: [{ question: QUESTION, header: 'Total', options }] } },
      { text: SUB_AGENT_PROMPT, tool: 'subagent', input: { description: 'Count', prompt: SUB_AGENT_TASK, agent: 'general' } },
      { text: SUB_AGENT_COMMAND_PROMPT, tool: 'subagent', input: { description: 'Run', prompt: COMMAND_PROMPT, agent: 'general' } },
    ],
    waitToAnswer,
  });
  const endsFile = path.join(home, 'ends.txt');
  const inbox = createAgentInbox({ directory: () => path.join(home, 'inboxes') });
  const config = {
    ...model.config,
    plugins: [
      ...['agent-event-plugin', 'agent-message-plugin', 'activity-plugin'].map((name) => shipPlugin(name, path.join(home, name))),
      writeOpencodePlugin(path.join(home, 'ends'), buildEndRecorder(endsFile)),
    ],
    permissions: [{ action: 'shell', resource: '*', effect: 'ask' }],
  };
  const env = { ...buildHomeVariables(home), ...model.environment, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) };
  const opencode = createTestOpencode({ binaryPath: BUNDLED_OPENCODE, homedir: home, environment: () => env });
  const createSession = () => opencode.createSession(worktreePath, null);
  const sessionId = await createSession();
  const activityFile = path.join(home, 'activity.json');
  const activity: AgentActivity = { isWorking: true, isWaitingForUser: false, since: new Date().toISOString() };
  fs.writeFileSync(activityFile, JSON.stringify(activity));
  const terminals = createPtySessions();
  after(() => terminals.close());
  let output = '';
  terminals.start(
    'agent',
    {
      command: BUNDLED_OPENCODE,
      args: buildOpencodeArgs([worktreePath, '--session', sessionId, '--prompt', firstPrompt]),
      cwd: worktreePath,
      env: { ...env, ...inbox.open(PROJECT_ID), [ACTIVITY_FILE_VARIABLE]: activityFile },
      cols: 120,
      rows: 40,
    },
    { onData: (_launchId, data) => (output += data), onExit: () => {} },
  );
  const terminal = {
    waitFor: (words: string) => waitUntil(`the terminal shows "${words}"`, () => output.includes(words)),
    press: (key: string) => terminals.write('agent', key),
  };
  const eventFile = path.join(worktreePath, '.devaim', 'agent-event.json');
  const readEvent = () => (fs.existsSync(eventFile) ? parseAgentEvent(fs.readFileSync(eventFile, 'utf8')) : null);
  const readActivity = () => JSON.parse(fs.readFileSync(activityFile, 'utf8')) as AgentActivity;
  // How each turn of a session ended, from the first.
  const listEnds = (id: string) =>
    (fs.existsSync(endsFile) ? fs.readFileSync(endsFile, 'utf8').split('\n') : []).flatMap((line) => {
      const [session, end] = line.split(' ');
      return session === id && end ? [end] : [];
    });
  return {
    ...{ inbox, sessionId, createSession, ranFile, model, terminal, readEvent, listEnds },
    isWorking: () => readActivity().isWorking,
    isWaitingForUser: () => readActivity().isWaitingForUser,
  };
}

// A plugin that writes each turn that ends, with its session.
function buildEndRecorder(file: string): string {
  return `import fs from 'node:fs';
export default {
  id: 'test.ends',
  setup({ event }) {
    const types = ['succeeded', 'failed', 'interrupted'].map((end) => 'session.execution.' + end);
    (async () => {
      for await (const { type, data } of event.subscribe({ types, signal: new AbortController().signal }))
        fs.appendFileSync(${JSON.stringify(file)}, data.sessionID + ' ' + type.split('.').at(-1) + '\\n');
    })();
    return () => {};
  },
};
`;
}

// Writes the file of a plugin where OpenCode loads it, as devaim does.
function shipPlugin(name: string, directory: string): string {
  return writeOpencodePlugin(directory, fs.readFileSync(path.join(import.meta.dirname, `${name}.ts`), 'utf8'));
}

// Fails after a while: a loop without an end would keep the test file alive after its test timed out.
async function waitUntil(what: string, isTrue: () => boolean): Promise<void> {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (!isTrue()) {
    if (Date.now() > deadline) throw new Error(`Timed out before ${what}.`);
    await setTimeout(50);
  }
}
