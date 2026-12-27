import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { RunningAgent } from '#main/conversations/application/ports.ts';
import type { Conversation, ConversationChange, ConversationEntry } from '#shared/contract';
import { applyConversationChange } from '#shared/conversation-changes.ts';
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
const LEAVE_PROMPT = 'Leave a program running.';
const PID_FILE = 'left.pid';
// More than devaim takes to hear of a crash, and to end what it left.
const LATE_END_MS = 500;

const TOOL_CALLS: ToolCall[] = [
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

      assert.deepEqual(whenNew, { entries: [], waitingMessages: [], isWorking: false });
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
    // Its work goes on until the sub-agent ends. It then reads the answer.
    assert.deepEqual(running.workChanges, [true, false, true, false]);
    assert.deepEqual(summarize(running.conversation()), [`user: ${SUB_AGENT_PROMPT}`, 'build: ', 'build: Done.', 'build: Done.']);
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

  it('tells that it ended by itself, once', TEST_OPTIONS, async () => {
    const { start, sessionId, variables } = await setUp(FAKE_PROGRAM.binaryPath);
    variables.DEVAIM_FAKE_OPENCODE_CRASHING_ROUTE = `POST /api/session/${sessionId}/prompt`;
    const running = await start();

    await assert.rejects(() => running.agent.send('Say hello.'));
    await waitUntil('devaim hears of the end', () => running.countEnds() > 0);
    await running.agent.close();

    assert.equal(running.countEnds(), 1);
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

    await running.agent.send('Say hello.');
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
  countEnds(): number;
}

// A project with a session, in a home of its own, on a model that calls a tool when a prompt says so.
async function setUp(
  binaryPath: string,
  { waitToAnswer, eventsTimeoutMs }: { waitToAnswer?: (text: string) => Promise<void>; eventsTimeoutMs?: number } = {},
) {
  const home = createTemporaryDirectory();
  const worktree = path.join(home, 'worktree');
  fs.mkdirSync(worktree);
  fs.writeFileSync(path.join(worktree, 'count.ts'), 'export const count = 1;\n');
  const model = await startStubModel({ toolCalls: TOOL_CALLS, refusals: REFUSALS, waitToAnswer });
  const configContent = JSON.stringify(model.config);
  const variables: Record<string, string> = { ...buildHomeVariables(home), ...model.environment };
  const environment = () => variables;
  const opencode = createTestOpencode({ binaryPath, homedir: home, environment, fetchInitialConfigContent: async () => configContent });
  const sessionId = await opencode.createSession(worktree, null);
  const harness = createOpencodeHarness({ binaryPath, environment, databaseGate: createOpencodeDatabaseGate(), eventsTimeoutMs });
  const start = async (launch: { sessionId?: string } = {}): Promise<StartedAgent> => {
    let conversation: Conversation | null = null;
    let endCount = 0;
    const workChanges: boolean[] = [];
    const onChange = (change: ConversationChange) => {
      assert.ok(conversation, 'No change comes before the conversation.');
      conversation = applyConversationChange(conversation, change);
      if (change.kind === 'work-changed') workChanges.push(change.isWorking);
    };
    const agent = await harness.start(
      { directory: worktree, sessionId, configContent, ...launch },
      { onChange, onEnd: () => (endCount += 1) },
    );
    after(() => agent.close());
    conversation = agent.conversation;
    return { agent, conversation: () => conversation ?? agent.conversation, workChanges, countEnds: () => endCount };
  };
  return { start, home, worktree, sessionId, model, variables };
}

// Sends a message, and waits until the agent has done what it asks.
async function say({ agent, conversation }: StartedAgent, text: string): Promise<void> {
  const { length } = conversation().entries;
  await agent.send(text);
  await waitUntil(`the agent answers "${text}"`, () => conversation().entries.length > length + 1 && !conversation().isWorking);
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
