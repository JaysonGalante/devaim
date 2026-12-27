import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { RunningAgent } from '#main/conversations/application/ports.ts';
import type { AgentRequest, Conversation, ConversationChange, ConversationEntry } from '#shared/contract';
import { applyConversationChange } from '#shared/conversation-changes.ts';
import { UserFacingError } from '#shared/errors.ts';
import { itParam } from '#test-support/it-param.ts';
import { BUNDLED_OPENCODE, buildHomeVariables } from '#test-support/opencode-api-spec.ts';
import { OPENCODE_PROGRAMS } from '#test-support/opencode-home.ts';
import { type Refusal, type ToolCall, startStubModel } from '#test-support/stub-model.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createTestOpencode } from '#test-support/test-opencode.ts';
import { waitUntil } from '#test-support/wait-until.ts';
import { createOpencodeDatabaseGate } from './opencode-database-gate.ts';
import { createOpencodeHarness } from './opencode-harness.ts';

const FAKE_PROGRAM = OPENCODE_PROGRAMS[0]!;
const BUNDLED_PROGRAM = { name: 'the bundled OpenCode', binaryPath: BUNDLED_OPENCODE };
const TEST_OPTIONS = { timeout: 60_000 };
const READ_PROMPT = 'Read the file.';
const UNKNOWN_TOOL_PROMPT = 'Call a tool that does not exist.';
const SUB_AGENT_PROMPT = 'Ask a sub-agent.';
const SUB_AGENT_TASK = 'Count the invitations.';
const RETRIED_PROMPT = 'Answer at the second try.';
const REFUSED_PROMPT = 'Never answer.';
// The fake OpenCode asks when it reads these words. The bundled one asks as its model calls a tool.
const PERMISSION_PROMPT = 'Ask for a permission.';
const QUESTION_PROMPT = 'Ask a question.';
const SUB_AGENT_PERMISSION_PROMPT = 'Ask a sub-agent to run a command.';
const SUB_AGENT_COMMAND_TASK = 'Run the command.';
const LONG_PROMPT = 'Take your time.';
const LEAVE_PROMPT = 'Leave a program running.';
const MOVE_PROMPT = 'Go to the other worktree.';
const SUB_AGENT_MOVE_PROMPT = 'Send a sub-agent to the other worktree.';
const SUB_AGENT_MOVE_TASK = 'Work in the other worktree.';
const OTHER_WORKTREE = 'other-worktree';
const PID_FILE = 'left.pid';
// More than devaim takes to hear of a crash, and to end what it left.
const LATE_END_MS = 500;
// More than OpenCode takes to start an agent again after the end of its sub-agent.
const LATE_START_MS = 300;
const SLOW_ANSWER_MS = 600;
// What the user takes at least from one button to the next.
const CLICK_MS = 50;
// Less than devaim waits for an agent that it expects to start.
const START_WAIT_MS = 4_500;

const MOVE_CALL = { tool: 'execute', input: { code: `return tools.opencode.session.move({ directory: '../${OTHER_WORKTREE}' });` } };
const ASKED_COMMAND = { tool: 'shell', input: { command: 'printf asked', description: 'Say it' } };
const QUESTION = {
  question: 'Which total do you mean?',
  header: 'Total',
  options: [
    { label: 'Sent', description: 'The invitations sent' },
    { label: 'Accepted', description: 'The invitations accepted' },
  ],
};
const ASKING_CONFIG = { permissions: [{ action: 'shell', resource: 'printf *', effect: 'ask' }] };

const TOOL_CALLS: ToolCall[] = [
  { text: MOVE_PROMPT, ...MOVE_CALL },
  { text: `You are a subagent spawned by another session.\n${SUB_AGENT_MOVE_TASK}`, ...MOVE_CALL },
  { text: SUB_AGENT_MOVE_PROMPT, tool: 'subagent', input: { description: 'Move', prompt: SUB_AGENT_MOVE_TASK, agent: 'general' } },
  { text: PERMISSION_PROMPT, ...ASKED_COMMAND },
  { text: `You are a subagent spawned by another session.\n${SUB_AGENT_COMMAND_TASK}`, ...ASKED_COMMAND },
  { text: QUESTION_PROMPT, tool: 'question', input: { questions: [QUESTION] } },
  {
    text: SUB_AGENT_PERMISSION_PROMPT,
    tool: 'subagent',
    input: { description: 'Run', prompt: SUB_AGENT_COMMAND_TASK, agent: 'general' },
  },
  { text: READ_PROMPT, tool: 'read', input: { path: 'count.ts' } },
  { text: UNKNOWN_TOOL_PROMPT, tool: 'count', input: { path: 'count.ts' } },
  { text: SUB_AGENT_PROMPT, tool: 'subagent', input: { description: 'Count', prompt: SUB_AGENT_TASK, agent: 'general' } },
  {
    text: LEAVE_PROMPT,
    tool: 'shell',
    input: { command: `sleep 300 > /dev/null 2>&1 & echo $! > ${PID_FILE}`, description: 'Start a program' },
  },
];

const TOO_MANY_REQUESTS = 429;
const BAD_REQUEST = 400;
const REFUSALS: Refusal[] = [
  { text: RETRIED_PROMPT, status: TOO_MANY_REQUESTS, count: 1 },
  { text: REFUSED_PROMPT, status: BAD_REQUEST, count: 1 },
];

describe('the agent of a project', () => {
  itParam(
    'tells each change of its conversation, which its next start then reads the same, in ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { start } = await setUp(binaryPath);
      const first = await start();
      const whenNew = first.conversation();
      await say(first, 'Say hello.');
      await say(first, 'Say it again.');
      await first.agent.close();

      const second = await start();

      assert.deepEqual(whenNew, { entries: [], waitingMessages: [], requests: [], isWorking: false });
      assert.deepEqual(summarize(first.conversation()), ['user: Say hello.', 'build: Done.', 'user: Say it again.', 'build: Done.']);
      assert.deepEqual(second.agent.conversation, first.conversation());
    },
    TEST_OPTIONS,
  );

  itParam(
    'tells ${value.title}',
    [
      { title: 'what a tool gave', prompt: READ_PROMPT, status: 'done', output: /Read file count\.ts/ },
      { title: 'why a tool failed', prompt: UNKNOWN_TOOL_PROMPT, status: 'failed', output: /No tool named "count"/ },
    ],
    async ({ prompt, status, output }) => {
      const { start } = await setUp(BUNDLED_PROGRAM.binaryPath);
      const first = await start();
      await say(first, prompt);
      await first.agent.close();

      const second = await start();

      const [, step] = first.conversation().entries;
      const call = step?.kind === 'agent-step' ? step.parts.find((part) => part.kind === 'tool-call') : undefined;
      assert.deepEqual({ status: call?.status, input: call?.input }, { status, input: { path: 'count.ts' } });
      assert.match(call?.output ?? '', output);
      assert.deepEqual(second.agent.conversation, first.conversation());
    },
    TEST_OPTIONS,
  );

  itParam(
    'tells ${value.title}, then stops working',
    [
      {
        title: 'one step for an answer that took two tries',
        prompt: RETRIED_PROMPT,
        entries: ['user: Answer at the second try.', 'build: Done.'],
      },
      { title: 'why its run failed', prompt: REFUSED_PROMPT, entries: ['user: Never answer.', 'build: ', 'failed-run: Refused.'] },
    ],
    async ({ prompt, entries }) => {
      const { start } = await setUp(BUNDLED_PROGRAM.binaryPath);
      const first = await start();
      await say(first, prompt);
      await first.agent.close();

      const second = await start();

      assert.deepEqual({ told: summarize(first.conversation()), read: summarize(second.conversation()) }, { told: entries, read: entries });
      assert.equal(first.conversation().isWorking, false);
    },
    TEST_OPTIONS,
  );

  it('still has the message that waited when devaim closed it', TEST_OPTIONS, async () => {
    const answer = Promise.withResolvers<void>();
    const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: async (text) => (text === 'Say hello.' ? answer.promise : undefined),
    });
    const first = await start();
    await first.agent.send('Say hello.');
    await waitUntil('the agent works', () => model.userTexts.includes('Say hello.'));
    await first.agent.send('Wait for me.');
    await first.agent.close();
    answer.resolve();

    const second = await start();

    assert.deepEqual(
      second.agent.conversation.waitingMessages.map(({ text }) => text),
      ['Wait for me.'],
    );
  });

  it('works as long as one of its sub-agents does, whose own conversation stays apart', TEST_OPTIONS, async () => {
    const subAgent = Promise.withResolvers<void>();
    const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: async (text) => (text.includes(SUB_AGENT_TASK) ? subAgent.promise : undefined),
    });
    const running = await start();
    await running.agent.send(SUB_AGENT_PROMPT);
    await waitUntil('the agent has answered', () => summarize(running.conversation()).includes('build: Done.'));
    await waitUntil('the sub-agent works', () => model.userTexts.some((text) => text.includes(SUB_AGENT_TASK)));

    const isWorkingWithSubAgent = running.conversation().isWorking;
    subAgent.resolve();
    await waitUntil('the agent has read what its sub-agent found', () => summarize(running.conversation()).length === 4);
    await waitUntil('the agent is done', () => !running.conversation().isWorking);

    assert.equal(isWorkingWithSubAgent, true);
    // It has not stopped in between, although no session works for a few milliseconds.
    assert.deepEqual(running.workChanges, [true, false]);
    assert.deepEqual(summarize(running.conversation()), [`user: ${SUB_AGENT_PROMPT}`, 'build: ', 'build: Done.', 'build: Done.']);
  });

  for (const { name, binaryPath } of OPENCODE_PROGRAMS) {
    itParam(
      `asks the user, then \${value.title}, in ${name}`,
      [
        {
          title: 'goes on once a permission is given',
          prompt: PERMISSION_PROMPT,
          answer: (agent: RunningAgent, id: string) => agent.answerPermission(id, { kind: 'once' }),
          last: 'build: Done.',
        },
        {
          title: 'stops once a permission is denied',
          prompt: PERMISSION_PROMPT,
          answer: (agent: RunningAgent, id: string) => agent.answerPermission(id, { kind: 'denied', reason: null }),
          last: 'stopped-run',
        },
        {
          title: 'goes on once a permission is denied with a reason',
          prompt: PERMISSION_PROMPT,
          answer: (agent: RunningAgent, id: string) => agent.answerPermission(id, { kind: 'denied', reason: 'Use another command.' }),
          last: 'build: Done.',
        },
        {
          title: 'goes on once a question is answered',
          prompt: QUESTION_PROMPT,
          answer: (agent: RunningAgent, id: string) => agent.answerQuestions(id, { q0: ['My own words'] }),
          last: 'build: Done.',
        },
        {
          title: 'stops once a question is dismissed',
          prompt: QUESTION_PROMPT,
          answer: (agent: RunningAgent, id: string) => agent.answerQuestions(id, null),
          last: 'stopped-run',
        },
      ],
      async ({ prompt, answer, last }) => {
        const { start } = await setUp(binaryPath);
        const running = await start();
        const request = await askUser(running, prompt);
        const answeredAt = performance.now();

        await answer(running.agent, request.id);
        await waitUntil('the agent is done', () => !running.conversation().isWorking);

        const isLate = performance.now() - answeredAt > START_WAIT_MS;
        assert.deepEqual(
          { kind: request.kind, requests: running.conversation().requests, last: summarize(running.conversation()).at(-1), isLate },
          { kind: prompt === QUESTION_PROMPT ? 'question' : 'permission', requests: [], last, isLate: false },
        );
        await assert.rejects(() => answer(running.agent, request.id), new UserFacingError('errors.agents.requestClosed'));
      },
      TEST_OPTIONS,
    );
  }

  itParam(
    'stops when the user says so, and goes on with the next message, in ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { start } = await setUp(binaryPath, { waitToAnswer: waitForeverOn(LONG_PROMPT) });
      const running = await start();
      await running.agent.send(LONG_PROMPT);
      await waitUntil('the agent has read the message', () => running.conversation().entries.length > 0);

      await running.agent.stop();
      const whenStopped = running.conversation();
      await say(running, 'Say hello.');

      assert.deepEqual(
        { isWorking: whenStopped.isWorking, last: whenStopped.entries.at(-1)?.kind },
        { isWorking: false, last: 'stopped-run' },
      );
      assert.equal(summarize(running.conversation()).at(-1), 'build: Done.');
      assert.equal(countStops(running.conversation()), 1);
    },
    TEST_OPTIONS,
  );

  itParam(
    'no longer asks once the user stops it, in ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { start } = await setUp(binaryPath);
      const running = await start();
      await askUser(running, PERMISSION_PROMPT);

      await running.agent.stop();

      assert.deepEqual(
        { requests: running.conversation().requests, stops: countStops(running.conversation()) },
        { requests: [], stops: 1 },
      );
    },
    TEST_OPTIONS,
  );

  it('takes its next step on another model of the same provider, without a restart', TEST_OPTIONS, async () => {
    const { start } = await setUp(BUNDLED_PROGRAM.binaryPath);
    const running = await start();
    await say(running, 'Say hello.');

    await running.agent.switchModel({ providerID: 'stub', id: 'other' });
    await say(running, 'Say it again.');

    const models = running.conversation().entries.flatMap((entry) => (entry.kind === 'agent-step' ? [entry.model] : []));
    assert.deepEqual({ models, ends: running.countEnds() }, { models: ['stub/model', 'stub/other'], ends: 0 });
  });

  it('answers a message sent while it stops', TEST_OPTIONS, async () => {
    // The answer to the second message takes longer than the stop.
    const waitToAnswer = (text: string) => (text.includes(LONG_PROMPT) ? new Promise<void>(() => {}) : setTimeout(SLOW_ANSWER_MS));
    const { start } = await setUp(BUNDLED_PROGRAM.binaryPath, { waitToAnswer });
    const running = await start();
    await running.agent.send(LONG_PROMPT);
    await waitUntil('the agent has the message', () => running.conversation().entries.length > 0);

    const stopping = running.agent.stop();
    await setTimeout(CLICK_MS);
    await Promise.all([stopping, running.agent.send('Do this instead.')]);
    await waitUntil('the agent is done', () => !running.conversation().isWorking);

    assert.deepEqual(summarize(running.conversation()).slice(-3), ['stopped-run', 'user: Do this instead.', 'build: Done.']);
  });

  it('tells the user when it does not stop', TEST_OPTIONS, async () => {
    const { start, variables } = await setUp(FAKE_PROGRAM.binaryPath, { stopTimeoutMs: 200 });
    variables.DEVAIM_FAKE_OPENCODE_IGNORES_STOP = '1';
    const running = await start();
    await running.agent.send(LONG_PROMPT);
    await waitUntil('the agent writes', () => running.conversation().entries.length === 2);

    await assert.rejects(() => running.agent.stop(), new UserFacingError('errors.agents.notStopped'));
  });

  it('tells the folder that the agent moves to, and goes on there', TEST_OPTIONS, async () => {
    const { start, home } = await setUp(BUNDLED_PROGRAM.binaryPath);
    const otherWorktree = path.join(home, OTHER_WORKTREE);
    fs.mkdirSync(otherWorktree);
    const running = await start();

    await say(running, MOVE_PROMPT);
    await say(running, 'Say hello.');

    assert.deepEqual(
      { directories: running.directories, last: summarize(running.conversation()).at(-1) },
      { directories: [otherWorktree], last: 'build: Done.' },
    );
  });

  it('stays in its folder when its sub-agent moves to another one', TEST_OPTIONS, async () => {
    const { start, home, model } = await setUp(BUNDLED_PROGRAM.binaryPath);
    fs.mkdirSync(path.join(home, OTHER_WORKTREE));
    const running = await start();

    await say(running, SUB_AGENT_MOVE_PROMPT);

    const hasSubAgentRun = model.userTexts.some((text) => text.endsWith(SUB_AGENT_MOVE_TASK));
    assert.deepEqual({ hasSubAgentRun, directories: running.directories }, { hasSubAgentRun: true, directories: [] });
  });

  it('does nothing when the user stops an agent that rests', TEST_OPTIONS, async () => {
    const { start } = await setUp(FAKE_PROGRAM.binaryPath);
    const running = await start();
    await say(running, 'Say hello.');
    const before = running.conversation();

    await running.agent.stop();

    assert.equal(running.conversation(), before);
  });

  itParam(
    'stops with its sub-agent, ${value.title}, and does not start again',
    [
      { title: 'which it waits for', isAgentWorking: false },
      { title: 'while both work', isAgentWorking: true },
    ],
    async ({ isAgentWorking }) => {
      // The model does not answer the agent that OpenCode starts again either.
      const waitToAnswer = waitForeverOn(SUB_AGENT_TASK, LONG_PROMPT, 'background-result');
      const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, { waitToAnswer });
      const running = await start();
      await running.agent.send(SUB_AGENT_PROMPT);
      await waitUntil('the agent has answered', () => summarize(running.conversation()).includes('build: Done.'));
      await waitUntil('the sub-agent works', () => model.userTexts.some((text) => text.includes(SUB_AGENT_TASK)));
      if (isAgentWorking) {
        await running.agent.send(LONG_PROMPT);
        await waitUntil('the agent works too', () => model.userTexts.includes(LONG_PROMPT));
      }

      await running.agent.stop();
      const whenStopped = running.conversation();
      await setTimeout(LATE_START_MS);

      assert.equal(running.conversation(), whenStopped);
      assert.deepEqual(
        { isWorking: whenStopped.isWorking, workChanges: running.workChanges, stops: countStops(whenStopped) },
        { isWorking: false, workChanges: [true, false], stops: 1 },
      );
    },
    TEST_OPTIONS,
  );

  itParam(
    'gives back a message that it has not read, in ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { start } = await setUp(binaryPath);
      const running = await start();
      const request = await askUser(running, PERMISSION_PROMPT);
      await running.agent.send('Forget me.');
      await waitUntil('the message waits', () => running.conversation().waitingMessages.length === 1);

      await running.agent.takeBack(running.conversation().waitingMessages[0]?.id ?? '');
      await running.agent.answerPermission(request.id, { kind: 'once' });
      await waitUntil('the agent is done', () => !running.conversation().isWorking);

      assert.deepEqual(running.conversation().waitingMessages, []);
      assert.equal(summarize(running.conversation()).includes('user: Forget me.'), false);
    },
    TEST_OPTIONS,
  );

  for (const { name, binaryPath } of OPENCODE_PROGRAMS) {
    itParam(
      `reads the message that waits once the user \${value.title}, in ${name}`,
      [
        {
          title: 'denies a permission',
          prompt: PERMISSION_PROMPT,
          refuse: (agent: RunningAgent, id: string) => agent.answerPermission(id, { kind: 'denied', reason: null }),
        },
        {
          title: 'dismisses a question',
          prompt: QUESTION_PROMPT,
          refuse: (agent: RunningAgent, id: string) => agent.answerQuestions(id, null),
        },
      ],
      async ({ prompt, refuse }) => {
        const { start } = await setUp(binaryPath);
        const running = await start();
        const request = await askUser(running, prompt);
        await running.agent.send('Do this instead.');
        await waitUntil('the message waits', () => running.conversation().waitingMessages.length === 1);

        await refuse(running.agent, request.id);
        await waitUntil('the agent is done', () => !running.conversation().isWorking);

        assert.deepEqual(summarize(running.conversation()).slice(-3), ['stopped-run', 'user: Do this instead.', 'build: Done.']);
      },
      TEST_OPTIONS,
    );
  }

  it('is not stopped by a denial with a reason, even with a message that waits', TEST_OPTIONS, async () => {
    const { start } = await setUp(BUNDLED_PROGRAM.binaryPath);
    const running = await start();
    const request = await askUser(running, PERMISSION_PROMPT);
    await running.agent.send('Do this instead.');
    await waitUntil('the message waits', () => running.conversation().waitingMessages.length === 1);

    await running.agent.answerPermission(request.id, { kind: 'denied', reason: 'Use another command.' });
    await waitUntil('the agent is done', () => !running.conversation().isWorking);

    assert.deepEqual(
      { stops: countStops(running.conversation()), end: summarize(running.conversation()).slice(-2) },
      { stops: 0, end: ['user: Do this instead.', 'build: Done.'] },
    );
  });

  it('gives the model the words of the user, as the answer and as the reason of a denial', TEST_OPTIONS, async () => {
    const { start } = await setUp(BUNDLED_PROGRAM.binaryPath);
    const running = await start();
    const question = await askUser(running, QUESTION_PROMPT);
    await running.agent.answerQuestions(question.id, { q0: ['Both of them'] });
    await waitUntil('the agent is done', () => !running.conversation().isWorking);
    const permission = await askUser(running, PERMISSION_PROMPT);
    await running.agent.answerPermission(permission.id, { kind: 'denied', reason: 'Use another command.' });
    await waitUntil('the agent is done', () => !running.conversation().isWorking);

    const outputs = running
      .conversation()
      .entries.flatMap((entry) =>
        entry.kind === 'agent-step' ? entry.parts.flatMap((part) => (part.kind === 'tool-call' ? [part.output] : [])) : [],
      );

    assert.equal(outputs.length, 2);
    assert.match(outputs[0] ?? '', /Both of them/);
    assert.equal(outputs[1], 'Use another command.');
  });

  it('asks for its sub-agent, which goes on once the user has answered', TEST_OPTIONS, async () => {
    const { start } = await setUp(BUNDLED_PROGRAM.binaryPath);
    const running = await start();
    const request = await askUser(running, SUB_AGENT_PERMISSION_PROMPT);

    await running.agent.answerPermission(request.id, { kind: 'once' });
    await waitUntil('the agent has read what its sub-agent did', () => summarize(running.conversation()).length === 4);

    assert.deepEqual(
      { resources: request.kind === 'permission' && request.resources, requests: running.conversation().requests },
      { resources: ['printf asked'], requests: [] },
    );
  });

  it('reads a conversation of more messages than OpenCode gives at once', TEST_OPTIONS, async () => {
    const { start, home, sessionId } = await setUp(FAKE_PROGRAM.binaryPath);
    const texts = Array.from({ length: 400 }, (_, index) => `Message ${index}`);
    const messages = texts.map((text, index) => ({ id: `msg_${index}`, type: 'user', text, time: { created: index } }));
    fs.writeFileSync(path.join(home, '.local/share/opencode/fake-messages.json'), JSON.stringify({ [sessionId]: messages }));

    const { agent } = await start();

    assert.deepEqual(
      summarize(agent.conversation),
      texts.map((text) => `user: ${text}`),
    );
  });

  it('tells that it ended by itself, once, and nothing after that', TEST_OPTIONS, async () => {
    const { start, sessionId, variables } = await setUp(FAKE_PROGRAM.binaryPath);
    variables.DEVAIM_FAKE_OPENCODE_CRASHING_ROUTE = `POST /api/session/${sessionId}/interrupt`;
    const running = await start();
    const request = await askUser(running, PERMISSION_PROMPT);
    await running.agent.send('Do this instead.');

    // devaim starts the agent again for the message that waits, and OpenCode crashes.
    await assert.rejects(() => running.agent.answerPermission(request.id, { kind: 'denied', reason: null }));
    await waitUntil('devaim hears of the end', () => running.countEnds() > 0);
    const workChanges = [...running.workChanges];
    await setTimeout(LATE_END_MS);
    await running.agent.close();

    assert.deepEqual({ ends: running.countEnds(), workChanges: running.workChanges }, { ends: 1, workChanges });
  });

  it('says nothing of its end once devaim closes it, even right after a crash', TEST_OPTIONS, async () => {
    const { start, sessionId, variables } = await setUp(FAKE_PROGRAM.binaryPath);
    variables.DEVAIM_FAKE_OPENCODE_CRASHING_ROUTE = `POST /api/session/${sessionId}/prompt`;
    const running = await start();
    await assert.rejects(() => running.agent.send('Say hello.'));

    await running.agent.close();
    await setTimeout(LATE_END_MS);

    assert.equal(running.countEnds(), 0);
  });

  it('ends its server when only the events end, as devaim could not follow it', TEST_OPTIONS, async () => {
    const { start, variables } = await setUp(FAKE_PROGRAM.binaryPath);
    variables.DEVAIM_FAKE_OPENCODE_LOSES_EVENTS = '1';
    const running = await start();

    // The server can end before it answers.
    await running.agent.send('Say hello.').catch(() => {});
    await waitUntil('devaim hears of the end', () => running.countEnds() > 0);

    await assert.rejects(() => running.agent.send('Say it again.'), { message: 'fetch failed' });
  });

  it('does not wait for ever for a server that sends no event', TEST_OPTIONS, async () => {
    const { start, variables } = await setUp(FAKE_PROGRAM.binaryPath, { eventsTimeoutMs: 200 });
    variables.DEVAIM_FAKE_OPENCODE_STALLED_ROUTE = 'GET /api/event';

    await assert.rejects(() => start(), { message: 'OpenCode did not send its events.' });
  });

  it('runs for longer than devaim waits for its first event', TEST_OPTIONS, async () => {
    const eventsTimeoutMs = 1_000;
    const { start } = await setUp(FAKE_PROGRAM.binaryPath, { eventsTimeoutMs });
    const running = await start();

    await setTimeout(eventsTimeoutMs + LATE_END_MS);
    await say(running, 'Say hello.');

    assert.deepEqual(
      { conversation: summarize(running.conversation()), ends: running.countEnds() },
      { conversation: ['user: Say hello.', 'build: Done.'], ends: 0 },
    );
  });

  it('ends the programs that it left running, and says nothing, when devaim closes it', TEST_OPTIONS, async () => {
    const { start, worktree } = await setUp(BUNDLED_PROGRAM.binaryPath);
    const running = await start();
    await say(running, LEAVE_PROMPT);
    const programId = Number(fs.readFileSync(path.join(worktree, PID_FILE), 'utf8'));
    const wasRunning = isRunning(programId);

    await running.agent.close();

    assert.deepEqual(
      { wasRunning, isRunning: isRunning(programId), ends: running.countEnds() },
      { wasRunning: true, isRunning: false, ends: 0 },
    );
  });

  itParam(
    'does not start on a session that is gone, in ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { start } = await setUp(binaryPath);

      const act = () => start({ sessionId: 'ses_gone' });

      await assert.rejects(act, { message: /OpenCode answered 404 .*Session not found: ses_gone/ });
    },
    TEST_OPTIONS,
  );
});

interface StartedAgent {
  agent: RunningAgent;
  // What the changes made of the conversation so far.
  conversation(): Conversation;
  // What devaim was told of its work, in order.
  workChanges: boolean[];
  directories: string[];
  countEnds(): number;
}

// A project with a session, in a home of its own, on a model that calls a tool when a prompt says so.
async function setUp(
  binaryPath: string,
  { waitToAnswer, ...timeouts }: { waitToAnswer?: (text: string) => Promise<void>; eventsTimeoutMs?: number; stopTimeoutMs?: number } = {},
) {
  const home = createTemporaryDirectory();
  const worktree = path.join(home, 'worktree');
  fs.mkdirSync(worktree);
  fs.writeFileSync(path.join(worktree, 'count.ts'), 'export const count = 1;\n');
  const model = await startStubModel({ toolCalls: TOOL_CALLS, refusals: REFUSALS, waitToAnswer });
  const configContent = JSON.stringify({ ...model.config, ...ASKING_CONFIG });
  const variables: Record<string, string> = { ...buildHomeVariables(home), ...model.environment };
  const environment = () => variables;
  const opencode = createTestOpencode({ binaryPath, homedir: home, environment, fetchInitialConfigContent: async () => configContent });
  const sessionId = await opencode.createSession(worktree, null);
  const harness = createOpencodeHarness({ binaryPath, environment, databaseGate: createOpencodeDatabaseGate(), ...timeouts });
  const start = async (launch: { sessionId?: string } = {}): Promise<StartedAgent> => {
    let conversation: Conversation | null = null;
    let endCount = 0;
    const directories: string[] = [];
    const workChanges: boolean[] = [];
    const onChange = (change: ConversationChange) => {
      assert.ok(conversation, 'No change comes before the conversation.');
      conversation = applyConversationChange(conversation, change);
      if (change.kind === 'work-changed') workChanges.push(change.isWorking);
    };
    const agent = await harness.start(
      { directory: worktree, sessionId, configContent, ...launch },
      { onChange, onMove: (directory) => void directories.push(directory), onEnd: () => (endCount += 1) },
    );
    after(() => agent.close());
    conversation = agent.conversation;
    return { agent, conversation: () => conversation ?? agent.conversation, workChanges, directories, countEnds: () => endCount };
  };
  return { start, home, worktree, sessionId, model, variables };
}

// Sends a message, and waits until the agent has done what it asks.
async function say({ agent, conversation }: StartedAgent, text: string): Promise<void> {
  const { length } = conversation().entries;
  await agent.send(text);
  await waitUntil(`the agent answers "${text}"`, () => conversation().entries.length > length + 1 && !conversation().isWorking);
}

// Sends a message that has the agent ask something, and gives what it asks.
async function askUser({ agent, conversation }: StartedAgent, text: string): Promise<AgentRequest> {
  await agent.send(text);
  await waitUntil('the agent asks', () => conversation().requests.length > 0);
  const [request] = conversation().requests;
  assert.ok(request);
  return request;
}

// The model never answers a message with one of these texts.
function waitForeverOn(...texts: string[]): (text: string) => Promise<void> {
  return (text) => (texts.some((one) => text.includes(one)) ? new Promise(() => {}) : Promise.resolve());
}

function countStops({ entries }: Conversation): number {
  return entries.filter(({ kind }) => kind === 'stopped-run').length;
}

function summarize({ entries }: Conversation): string[] {
  return entries.map(summarizeEntry);
}

function summarizeEntry(entry: ConversationEntry): string {
  if (entry.kind === 'user-message') return `user: ${entry.text}`;
  if (entry.kind === 'failed-run') return `failed-run: ${entry.reason}`;
  if (entry.kind !== 'agent-step') return entry.kind;
  return `${entry.agentName}: ${entry.parts.map((part) => (part.kind === 'text' ? part.text : '')).join('')}`;
}

function isRunning(processId: number): boolean {
  try {
    process.kill(processId, 0);
    return true;
  } catch {
    return false;
  }
}
