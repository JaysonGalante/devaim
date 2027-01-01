import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { buildOpencodeConfig } from '#main/agents/domain/opencode-config.ts';
import { approveFeaturePlan } from '#main/conversations/application/approve-feature-plan.ts';
import type { AgentHandlers, AgentLaunch, RunningAgent } from '#main/conversations/application/ports.ts';
import { deliverQuickPrompts, queueQuickPrompt } from '#main/conversations/application/receive-quick-prompt.ts';
import type { AgentMessage } from '#main/conversations/domain/agent-message.ts';
import type {
  AgentRequest,
  Conversation,
  ConversationChange,
  ConversationEntry,
  ConversationMedia,
  DevaimRequest,
  FileEdit,
  PlanResultReference,
  TodoItem,
} from '#shared/contract';
import { applyConversationChange, findImplementationRequest } from '#shared/conversation-changes.ts';
import { UserFacingError } from '#shared/errors.ts';
import { FEATURE_PLAN_FILE, featurePlanRevision } from '#shared/feature-plan.ts';
import { MAX_MESSAGE_FILES_BYTES } from '#shared/message-files.ts';
import { createTestCollection } from '#test-support/fakes.ts';
import { generateConversation } from '#test-support/generators/conversation.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { BUNDLED_OPENCODE, buildHomeVariables } from '#test-support/opencode-api-spec.ts';
import { OPENCODE_PROGRAMS } from '#test-support/opencode-home.ts';
import { shipTodoTool } from '#test-support/opencode-plugins.ts';
import { createIdleConversation } from '#test-support/running-agent.ts';
import { type Refusal, STUB_LIMIT, STUB_TOKENS, type ToolCall, startStubModel } from '#test-support/stub-model.ts';
import { createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { createTestOpencode } from '#test-support/test-opencode.ts';
import { waitUntil } from '#test-support/wait-until.ts';
import { createOpencodeDatabaseGate } from './opencode-database-gate.ts';
import { createOpencodeHarness } from './opencode-harness.ts';
import { startOpencodeServerSession } from './opencode-server.ts';

const FAKE_PROGRAM = OPENCODE_PROGRAMS[0]!;
const BUNDLED_PROGRAM = { name: 'the bundled OpenCode', binaryPath: BUNDLED_OPENCODE };
const TEST_OPTIONS = { timeout: 60_000 };
const READ_PROMPT = 'Read the file.';
const READ_VIDEO_PROMPT = 'Watch the video.';
// Its client refuses an event over 16 MB, where the content takes a third more, and OpenCode a file over 20 MB.
const LARGE_VIDEO_BYTES = 15 * 1024 * 1024;
const SMALL_VIDEO = Buffer.concat([Buffer.from('\0\0\0\x18ftypmp42', 'latin1'), Buffer.alloc(100, 7)]);
const SMALL_PICTURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPwOjkFK2IYWhIAP69pwZC7ue8AAAAASUVORK5CYII=',
  'base64',
);
const UNKNOWN_TOOL_PROMPT = 'Call a tool that does not exist.';
const SUB_AGENT_PROMPT = 'Ask a sub-agent.';
const SUB_AGENT_TASK = 'Count the invitations.';
const TODO_PROMPT = 'Plan the work.';
const RETRIED_PROMPT = 'Answer at the second try.';
const REFUSED_PROMPT = 'Never answer.';
// The fake OpenCode asks when it reads these words. The bundled one asks as its model calls a tool.
const PERMISSION_PROMPT = 'Ask for a permission.';
const QUESTION_PROMPT = 'Ask a question.';
const SUB_AGENT_PERMISSION_PROMPT = 'Ask a sub-agent to run a command.';
const SUB_AGENT_COMMAND_TASK = 'Run the command.';
const EDIT_PROMPT = 'Change the count.';
const WRITE_PROMPT = 'Write a new file.';
const OVERWRITE_PROMPT = 'Write the whole count again.';
const EDIT_BY_WORKER_PROMPT = 'Have a worker change the count.';
const EDIT_BY_SEARCHER_PROMPT = 'Have a searcher change the count.';
const SUB_AGENT_EDIT_TASK = 'Change it now.';
const LONG_PROMPT = 'Take your time.';
const LEAVE_PROMPT = 'Leave a program running.';
const MOVE_PROMPT = 'Go to the other worktree.';
const SUB_AGENT_MOVE_PROMPT = 'Send a sub-agent to the other worktree.';
const SUB_AGENT_MOVE_TASK = 'Work in the other worktree.';
const OTHER_WORKTREE = 'other-worktree';
const PID_FILE = 'left.pid';
// OpenCode asks the model for the title of a new session too.
const TITLE_REQUEST = 'Reply with only the title.';
// More than devaim takes to hear of a crash, and to end what it left.
const LATE_END_MS = 500;
// More than OpenCode takes to start an agent again after the end of its sub-agent.
const LATE_START_MS = 300;
// Less than devaim waits for an agent that it expects to start.
const START_WAIT_MS = 4_500;

const MOVE_CALL = { tool: 'execute', input: { code: `return tools.opencode.session.move({ directory: '../${OTHER_WORKTREE}' });` } };
const EDIT_CALL = { tool: 'edit', input: { path: 'count.ts', oldString: '1', newString: '2' } };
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

const LARGE_UPLOAD = {
  kind: 'upload',
  name: 'log.txt',
  mimeType: 'text/plain',
  content: Buffer.alloc(MAX_MESSAGE_FILES_BYTES / 2 + 1, 'a').toString('base64'),
} as const;
// What a project adds to OpenCode.
const PROJECT_CONFIG = {
  '.opencode/agents/writer.md': '---\ndescription: Writes the docs\nmode: primary\n---\nYou write the docs.\n',
  '.opencode/commands/greet.md': '---\ndescription: Greets\n---\nGreet $ARGUMENTS now.\n',
  '.opencode/skills/count/SKILL.md': '---\nname: count\ndescription: Counts\n---\nCount each one once.\n',
};

const TODO_LIST: TodoItem[] = [
  { title: 'Read the count', status: 'done' },
  { title: 'Change it', status: 'active' },
];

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
  { text: READ_VIDEO_PROMPT, tool: 'read', input: { path: 'clip.mp4' } },
  { text: EDIT_PROMPT, ...EDIT_CALL },
  { text: WRITE_PROMPT, tool: 'write', input: { path: 'src/new.ts', content: 'export const sent = 1;\n' } },
  { text: OVERWRITE_PROMPT, tool: 'write', input: { path: 'count.ts', content: 'export const count = 3;\n' } },
  { text: `You are a subagent spawned by another session.\n${SUB_AGENT_EDIT_TASK}`, ...EDIT_CALL },
  { text: EDIT_BY_WORKER_PROMPT, tool: 'subagent', input: { description: 'Edit', prompt: SUB_AGENT_EDIT_TASK, agent: 'general' } },
  { text: EDIT_BY_SEARCHER_PROMPT, tool: 'subagent', input: { description: 'Edit', prompt: SUB_AGENT_EDIT_TASK, agent: 'explore' } },
  { text: TODO_PROMPT, tool: 'todo', input: { steps: TODO_LIST } },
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
      await say(first, 'Say it again.', { request: { kind: 'fix', subject: 'The count' } });
      await first.agent.close();

      const second = await start();

      assert.deepEqual(whatIsSaid(whenNew), whatIsSaid(generateConversation()));
      assert.deepEqual(listRequests(first.conversation()), [null, { kind: 'fix', subject: 'The count' }]);
      assert.deepEqual(summarize(first.conversation()), ['user: Say hello.', 'build: Done.', 'user: Say it again.', 'build: Done.']);
      assert.deepEqual(whatIsSaid(second.agent.conversation), whatIsSaid(first.conversation()));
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
      assert.deepEqual(whatIsSaid(second.agent.conversation), whatIsSaid(first.conversation()));
    },
    TEST_OPTIONS,
  );

  it('tells the steps of its work from its first message on, in place of the calls that keep them', TEST_OPTIONS, async () => {
    const { start } = await setUp(BUNDLED_PROGRAM.binaryPath, { config: buildTodoConfig() });
    const first = await start();
    await say(first, TODO_PROMPT);
    await first.agent.close();

    const second = await start();

    assert.deepEqual(first.conversation().todoList, TODO_LIST);
    assert.deepEqual(summarize(first.conversation()), ['user: Plan the work.', 'build: ', 'build: Done.']);
    assert.deepEqual(listCalls(first.conversation()), []);
    assert.deepEqual(whatIsSaid(second.agent.conversation), whatIsSaid(first.conversation()));
  });

  it('starts only the delivered implementation, and retains its request when reopened', TEST_OPTIONS, async () => {
    // Keep an unrelated turn open while the plan is approved.
    const { start, opencode, sessionId } = await setUp(BUNDLED_PROGRAM.binaryPath, { folder: PROJECT_CONFIG });
    const first = await start();
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    const request = { kind: 'implement-plan', subject: null, implementationId } as const;
    const permission = await askUser(first, PERMISSION_PROMPT);

    // Queue the plan behind a turn that needs permission.
    await first.agent.send({ text: 'Implement the approved plan.', request });
    await waitUntil('the approved plan is queued', () => findImplementationRequest(first.conversation(), implementationId) === 'queued');
    const queued = findImplementationRequest(first.conversation(), implementationId);
    const superseded = 'ad97cdda-5daa-4372-9b03-7ccf5b509a05';

    // Neither the agent picker nor a command can reroute a queued implementation.
    const mustWait = new UserFacingError('errors.agents.planImplementationQueued');
    await assert.rejects(() => first.agent.switchAgent('plan'), mustWait);
    await assert.rejects(() => first.agent.runCommand({ name: 'greet', words: 'Eve' }), mustWait);
    // The helper sees the same queued request before moving the primary worktree.
    assert.deepEqual(await opencode.listQueuedRequests(sessionId), ['implement-plan']);

    // Cancel a queued revision before OpenCode sends its text to the model.
    await first.agent.send({ text: 'Do not implement this stale revision.', request: { ...request, implementationId: superseded } });
    assert.equal(await first.agent.cancelImplementation(superseded), true);

    // Start the queued request and read its typed message after reopening.
    await first.agent.answerPermission(permission.id, { kind: 'once' });
    await waitUntil(
      'the approved plan starts and rests',
      () => findImplementationRequest(first.conversation(), implementationId) === 'finished' && !first.conversation().isWorking,
    );
    assert.equal(await first.agent.cancelImplementation(implementationId), false);
    assert.deepEqual(await opencode.listQueuedRequests(sessionId), []);
    await first.agent.close();
    const second = await start();

    assert.deepEqual(
      {
        queued,
        live: findImplementationRequest(first.conversation(), implementationId),
        reopened: findImplementationRequest(second.agent.conversation, implementationId),
        superseded: findImplementationRequest(second.agent.conversation, superseded),
      },
      { queued: 'queued', live: 'finished', reopened: 'delivered', superseded: null },
    );
  });

  itParam(
    'keeps the approved implementation linked when ${value.title} before output',
    [
      { title: 'the provider rejects it', prompt: REFUSED_PROMPT, shouldStop: false },
      { title: 'the user stops it', prompt: LONG_PROMPT, shouldStop: true },
    ],
    async ({ prompt, shouldStop }) => {
      // Start a typed implementation with a model that fails or waits for a stop.
      const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, { waitToAnswer: waitForeverOn(LONG_PROMPT) });
      const first = await start();
      const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
      await first.agent.send({ text: prompt, request: { kind: 'implement-plan', subject: null, implementationId } });
      if (shouldStop) {
        await waitUntil('the model receives the implementation request', () => model.launches.some(({ userText }) => userText === prompt));
        await first.agent.stop();
      }

      // The stop or failure belongs to the delivered approval.
      await waitUntil(
        'the approved implementation is interrupted',
        () => findImplementationRequest(first.conversation(), implementationId) === 'interrupted' && !first.conversation().isWorking,
      );
    },
    TEST_OPTIONS,
  );

  it('uses the configured default until the user selects Build for implementation', TEST_OPTIONS, async () => {
    // The session has no agent selection, but its project config selects Plan by default.
    const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      folder: { 'opencode.json': JSON.stringify({ default_agent: 'plan' }) },
    });
    const running = await start();
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    const message = { text: 'Implement the approved plan.', request: { kind: 'implement-plan', subject: null, implementationId } } as const;
    assert.equal(running.conversation().agentId, 'plan');
    await assert.rejects(() => running.agent.send(message), new UserFacingError('errors.agents.planNeedsBuild'));
    assert.equal(model.launches.length, 0);

    // An explicit Build selection takes precedence over that default.
    await running.agent.switchAgent('build');
    await running.agent.send(message);
    await waitUntil(
      'Build finishes the approved request',
      () => findImplementationRequest(running.conversation(), implementationId) === 'finished',
    );
  });

  it('resumes an unread quick prompt after Stop and restart only on an explicit repeat share', TEST_OPTIONS, async () => {
    const { start, worktree, sessionId, model, opencode } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: waitForeverOn(LONG_PROMPT),
    });
    const project = generateProject({ worktreePath: worktree, agentSessionId: sessionId });
    const projects = createTestCollection<typeof project>(createTemporaryDirectory(), 'project');
    projects.insert(project);
    const dependencies = { projects, notify() {} };
    const preview = { id: 'preview', title: 'The count', transcript: 'User: Where is the count?' };
    const first = await start();
    const open = (running: StartedAgent) =>
      createIdleConversation(running.agent, { read: () => ({ conversation: running.conversation(), changeNumber: 1 }) });
    const share = (opened: ReturnType<typeof open>) =>
      deliverQuickPrompts(dependencies, project.id, opened, queueQuickPrompt(projects, project.id, preview));
    const busy = open(first);
    await first.agent.send({ text: LONG_PROMPT });
    await waitUntil('the first request is running', () => model.userTexts.includes(LONG_PROMPT));
    const followUp = 'Check the report as well.';
    await first.agent.send({ text: followUp });
    await share(busy);
    await waitUntil('the transcript is waiting behind ordinary chat', () => first.conversation().waitingMessages.length === 2);
    await share(busy);
    const queued = first.conversation().waitingMessages;
    assert.deepEqual(
      queued.map(({ text }) => text),
      [followUp, preview.transcript],
    );

    // Neither Stop nor reopening the project should deliver the waiting messages.
    await first.agent.stop();
    await first.agent.close();
    assert.deepEqual(await opencode.listQueuedRequests(sessionId), ['quick-prompt']);
    const second = await start();
    const idle = open(second);
    await deliverQuickPrompts(dependencies, project.id, idle);
    assert.deepEqual(second.conversation().waitingMessages, queued);

    // Repeating the share wakes the same inbox. Both messages must arrive once, in order.
    await share(idle);
    await waitUntil(
      'the agent reads the transcript',
      () => second.conversation().waitingMessages.length === 0 && !second.conversation().isWorking,
    );
    await share(idle);

    assert.deepEqual(
      second.conversation().entries.filter((entry) => entry.kind === 'user-message' && entry.text !== LONG_PROMPT),
      queued,
    );
    assert.equal(model.userTexts.filter((message) => message.includes(preview.transcript)).length, 1);
    assert.deepEqual(await opencode.listQueuedRequests(sessionId), []);
  });

  it('resumes a queued approval without sending a second request', TEST_OPTIONS, async () => {
    // Close the server with an approved request still queued behind a permission.
    const { start } = await setUp(BUNDLED_PROGRAM.binaryPath);
    const first = await start();
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    const message = { text: 'Implement the approved plan.', request: { kind: 'implement-plan', subject: null, implementationId } } as const;
    await askUser(first, PERMISSION_PROMPT);
    await first.agent.send(message);
    await waitUntil('the implementation is queued', () => findImplementationRequest(first.conversation(), implementationId) === 'queued');
    await first.agent.close();

    // Resend the same ID to wake the idle server. The approved text is delivered once.
    const second = await start();
    assert.equal(findImplementationRequest(second.conversation(), implementationId), 'queued');
    await second.agent.send(message);
    await waitUntil('the queued request runs', () => findImplementationRequest(second.conversation(), implementationId) === 'finished');
    assert.equal(
      second.conversation().entries.filter((entry) => entry.kind === 'user-message' && entry.request?.kind === 'implement-plan').length,
      1,
    );
  });

  it('blocks rerouting between steps of a delivered implementation', TEST_OPTIONS, async () => {
    // Hold the first model call while it prepares to use a tool.
    const firstReply = Promise.withResolvers<void>();
    const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      folder: PROJECT_CONFIG,
      waitToAnswer: async (words) => (words === EDIT_PROMPT ? firstReply.promise : undefined),
    });
    const running = await start();
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    await running.agent.send({ text: EDIT_PROMPT, request: { kind: 'implement-plan', subject: null, implementationId } });
    await waitUntil('the provider receives the request', () => model.userTexts.includes(EDIT_PROMPT));

    // Neither the picker nor a command may change the agent during the implementation.
    const mustWait = new UserFacingError('errors.agents.planImplementationRunning');
    await assert.rejects(() => running.agent.switchAgent('plan'), mustWait);
    await assert.rejects(() => running.agent.runCommand({ name: 'greet', words: 'Eve' }), mustWait);
    firstReply.resolve();
    await waitUntil('Build finishes the request', () => findImplementationRequest(running.conversation(), implementationId) === 'finished');
    const agents = running.conversation().entries.flatMap((entry) => (entry.kind === 'agent-step' ? [entry.agentName] : []));
    assert.deepEqual(agents, ['build', 'build']);
    await running.agent.switchAgent('plan');
  });

  it('does not interrupt a finished implementation when the user stops a later message in its execution', TEST_OPTIONS, async () => {
    // The following chat message enters the inbox before the approved answer ends.
    const firstReply = Promise.withResolvers<void>();
    const text = 'Implement the approved plan.';
    const later = waitForeverOn(LONG_PROMPT);
    const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: (words) => (words === text ? firstReply.promise : later(words)),
    });
    const running = await start();
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    await running.agent.send({ text, request: { kind: 'implement-plan', subject: null, implementationId } });
    await waitUntil('the provider receives the request', () => model.userTexts.includes(text));
    await running.agent.send({ text: LONG_PROMPT });
    firstReply.resolve();
    await waitUntil('the provider receives the later message', () => model.userTexts.includes(LONG_PROMPT));

    // Stop the second turn. The implementation that already answered stays finished.
    await running.agent.stop();
    assert.equal(findImplementationRequest(running.conversation(), implementationId), 'finished');
  });

  it('does not assign an unrelated child result to a finished implementation', TEST_OPTIONS, async () => {
    // Ordinary chat starts a child. Its result arrives while the approved plan is answering.
    const childReply = Promise.withResolvers<void>();
    const planReply = Promise.withResolvers<void>();
    const text = 'Implement the approved plan.';
    const waitForResult = waitForeverOn('background-result');
    const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: async (words) => {
        if (words.endsWith(SUB_AGENT_TASK)) await childReply.promise;
        if (words === text) await planReply.promise;
        await waitForResult(words);
      },
    });
    const running = await start();
    await running.agent.send({ text: SUB_AGENT_PROMPT });
    await waitUntil(
      'ordinary chat answers with its child still active',
      () => running.conversation().workingSubAgentIds.length > 0 && summarize(running.conversation()).includes('build: Done.'),
    );
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    await running.agent.send({ text, request: { kind: 'implement-plan', subject: null, implementationId } });
    await waitUntil('the plan reaches the provider', () => model.userTexts.includes(text));
    childReply.resolve();
    await waitUntil('the ordinary chat child ends', () => running.conversation().workingSubAgentIds.length === 0);
    planReply.resolve();
    await waitUntil('the unrelated result reaches the provider', () =>
      model.userTexts.some((words) => words.includes('background-result')),
    );

    // Stopping the unrelated continuation cannot turn the answered approval into a retry.
    await running.agent.stop();
    assert.equal(findImplementationRequest(running.conversation(), implementationId), 'finished');
  });

  it('keeps implementation in progress while its background child is active', TEST_OPTIONS, async () => {
    // The approved turn starts a child. The child's result wakes the parent, which starts a second child.
    const firstChild = Promise.withResolvers<void>();
    const secondChild = Promise.withResolvers<void>();
    const secondTask = 'Check the invitation totals.';
    const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: async (text) => {
        if (text.endsWith(SUB_AGENT_TASK)) await firstChild.promise;
        if (text.endsWith(secondTask)) await secondChild.promise;
      },
      toolCalls: [
        {
          text: /<background-result\b[^>]*description="Count"/,
          tool: 'subagent',
          input: { description: 'Check the totals', prompt: secondTask, agent: 'explore' },
        },
      ],
    });
    const running = await start();
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    await running.agent.send({ text: SUB_AGENT_PROMPT, request: { kind: 'implement-plan', subject: null, implementationId } });
    await waitUntil(
      'the parent answers with a child still active',
      () => summarize(running.conversation()).includes('build: Done.') && running.conversation().workingSubAgentIds.length > 0,
    );
    // A separate parent turn can finish, but the approved attempt is still in flight.
    await running.agent.send({ text: 'Say hello.' });
    await waitUntil('a new message was delivered', () => summarize(running.conversation()).includes('user: Say hello.'));
    assert.equal(findImplementationRequest(running.conversation(), implementationId), 'started');

    // The parent's continuation and the child it starts still belong to the same approval.
    firstChild.resolve();
    await waitUntil('the continuation launches the second child', () => model.userTexts.some((text) => text.endsWith(secondTask)));
    assert.equal(findImplementationRequest(running.conversation(), implementationId), 'started');
    secondChild.resolve();
    await waitUntil(
      'the child settles the approved request',
      () => findImplementationRequest(running.conversation(), implementationId) === 'finished',
    );
  });

  it('lets the user retry an implementation after stopping its background work', TEST_OPTIONS, async () => {
    // Both the approval's child and the parent's continuation wait for a model response.
    const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: waitForeverOn(SUB_AGENT_TASK, 'background-result'),
    });
    const running = await start();
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    await running.agent.send({ text: SUB_AGENT_PROMPT, request: { kind: 'implement-plan', subject: null, implementationId } });
    await waitUntil('the child starts', () => model.userTexts.some((text) => text.endsWith(SUB_AGENT_TASK)));

    // Stop drains the child result and its continuation before allowing another attempt.
    await running.agent.stop();
    assert.equal(findImplementationRequest(running.conversation(), implementationId), 'interrupted');
    await running.agent.switchAgent('plan');
  });

  it('takes back the approved child result on Stop and keeps ordinary inbox messages', TEST_OPTIONS, async () => {
    // The approved child finishes while an unrelated turn is still answering, so its result is queued.
    const childReply = Promise.withResolvers<void>();
    const waitForOtherWork = waitForeverOn(LONG_PROMPT, 'background-result');
    const { start, model, observeInbox } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: (words) => (words.endsWith(SUB_AGENT_TASK) ? childReply.promise : waitForOtherWork(words)),
    });
    const running = await start();
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    await running.agent.send({ text: SUB_AGENT_PROMPT, request: { kind: 'implement-plan', subject: null, implementationId } });
    await waitUntil(
      'the parent answers while its child works',
      () => summarize(running.conversation()).includes('build: Done.') && running.conversation().workingSubAgentIds.length > 0,
    );
    await running.agent.send({ text: LONG_PROMPT });
    await waitUntil('ordinary work reaches the provider', () => model.userTexts.includes(LONG_PROMPT));
    childReply.resolve();
    await waitUntil('the approved child ends', () => running.conversation().workingSubAgentIds.length === 0);
    const queued = 'Keep this ordinary message.';
    await running.agent.send({ text: queued });
    await waitUntil('ordinary chat queues too', () => running.conversation().waitingMessages.some(({ text }) => text === queued));
    const readInbox = await observeInbox();
    const original = await readInbox();
    assert.deepEqual(original.map(({ type }) => type).toSorted(), ['synthetic', 'user']);

    // Stop makes the approval retryable and removes only its owned result.
    await running.agent.stop();
    assert.equal(findImplementationRequest(running.conversation(), implementationId), 'interrupted');
    assert.deepEqual(
      (await readInbox()).map(({ id }) => id),
      original.filter(({ type }) => type === 'user').map(({ id }) => id),
    );
    assert.deepEqual(
      running.conversation().waitingMessages.map(({ text }) => text),
      [queued],
    );
    await running.agent.switchAgent('plan');
    await say(running, 'Resume the chat.');
    assert.ok(summarize(running.conversation()).includes(`user: ${queued}`));
    assert.ok(!model.userTexts.some((words) => words.includes('background-result')));
  });

  it('settles an approved child result left idle by refusing an unrelated permission', TEST_OPTIONS, async () => {
    // An approved child finishes while unrelated chat is asking for permission.
    const childReply = Promise.withResolvers<void>();
    const results: PlanResultReference[] = [];
    const { start } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: async (words) => {
        if (words.endsWith(SUB_AGENT_TASK)) await childReply.promise;
      },
    });
    const running = await start({}, (result, isQueued) => {
      if (isQueued) results.push(result);
    });
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    await running.agent.send({ text: SUB_AGENT_PROMPT, request: { kind: 'implement-plan', subject: null, implementationId } });
    await waitUntil(
      'the approved parent answers before the child',
      () => summarize(running.conversation()).includes('build: Done.') && running.conversation().workingSubAgentIds.length > 0,
    );
    const permission = await askUser(running, PERMISSION_PROMPT);
    childReply.resolve();
    await waitUntil('the child result is queued', () => results.length === 1);

    // Refusing the permission leaves no running turn to read that result, so the approval becomes retryable.
    await running.agent.answerPermission(permission.id, { kind: 'denied', reason: null });
    await waitUntil(
      'the approval is retryable once the conversation rests',
      () => !running.conversation().isWorking && findImplementationRequest(running.conversation(), implementationId) === 'interrupted',
    );
    await running.agent.switchAgent('plan');
  });

  it('makes a stopped approval retryable before its inbox cleanup succeeds', TEST_OPTIONS, async (context) => {
    // An approved child leaves a result in the parent inbox while unrelated chat waits for permission.
    const childReply = Promise.withResolvers<void>();
    const { start, model, observeInbox, sessionId, worktree } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: async (words) => {
        if (words.endsWith(SUB_AGENT_TASK)) await childReply.promise;
      },
    });
    let result: PlanResultReference | undefined;
    const running = await start({}, (reference, isQueued) => {
      if (isQueued) result = reference;
    });
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    const plan = '# Invitations plan\n\nCount the invitations.\n';
    const revision = await featurePlanRevision(plan);
    let project = generateProject({
      type: 'feature',
      agentSessionId: sessionId,
      worktreePath: worktree,
      planApproval: { sessionId, revision, implementationId },
    });
    const opened = createIdleConversation(running.agent, { read: () => ({ conversation: running.conversation(), changeNumber: 1 }) });
    const approvalDependencies: Parameters<typeof approveFeaturePlan>[0] = {
      projects: {
        fetch: () => project,
        update: (_id, changes) => (project = { ...project, ...changes }),
      },
      openConversations: { find: async () => opened },
      notify: () => {},
      devaimFiles: { read: (_project, file) => (file === FEATURE_PLAN_FILE ? plan : null) },
    };
    await running.agent.send({ text: SUB_AGENT_PROMPT, request: { kind: 'implement-plan', subject: null, implementationId } });
    await waitUntil(
      'the approved parent answers before the child',
      () => summarize(running.conversation()).includes('build: Done.') && running.conversation().workingSubAgentIds.length > 0,
    );
    const permission = await askUser(running, PERMISSION_PROMPT);
    childReply.resolve();
    await waitUntil('the approved result reaches the inbox', () => result !== undefined);
    const readInbox = await observeInbox();
    const fetch = globalThis.fetch;
    let failures = 0;
    context.mock.method(globalThis, 'fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      const url = new URL(input instanceof Request ? input.url : input);
      if (method === 'DELETE' && url.pathname.endsWith(`/inbox/${result?.inboxId}`) && failures < 2) {
        failures += 1;
        return Promise.resolve(new Response('Inbox unavailable', { status: 500 }));
      }
      return fetch(input, init);
    });

    // Refusal makes the approval retryable. A send while cancellation still fails leaves the inbox untouched.
    await running.agent.answerPermission(permission.id, { kind: 'denied', reason: null });
    await waitUntil('the refusal ends and the first cancellation fails', () => !running.conversation().isWorking && failures === 1);
    assert.equal(findImplementationRequest(running.conversation(), implementationId), 'interrupted');
    const message = 'Continue the ordinary chat.';
    await assert.rejects(running.agent.send({ text: message }), /Inbox unavailable/);
    assert.ok((await readInbox()).some(({ id }) => id === result?.inboxId));
    assert.ok(!model.userTexts.includes(message));

    // Retrying the reviewed plan clears the old result before starting a new implementation.
    await approveFeaturePlan(approvalDependencies, project.id, sessionId, plan);
    const retry = project.planApproval;
    assert.ok(retry);
    assert.equal(retry.revision, revision);
    assert.notEqual(retry.implementationId, implementationId);
    await waitUntil(
      'the new implementation finishes',
      () => findImplementationRequest(running.conversation(), retry.implementationId) === 'finished',
    );
    assert.ok(!(await readInbox()).some(({ id }) => id === result?.inboxId));
    assert.ok(!model.userTexts.some((words) => words.includes('background-result')));
    assert.equal(findImplementationRequest(running.conversation(), implementationId), 'interrupted');
    await running.agent.switchAgent('plan');
  });

  it('takes back an earlier server’s approved results before reading new chat', TEST_OPTIONS, async () => {
    // The last server ends with an owned child result and an ordinary user message in the inbox.
    const childReply = Promise.withResolvers<void>();
    const results: PlanResultReference[] = [];
    const waitForOtherWork = waitForeverOn(LONG_PROMPT);
    const { start, model, observeInbox } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: (words) => (words.endsWith(SUB_AGENT_TASK) ? childReply.promise : waitForOtherWork(words)),
    });
    const first = await start({}, (result, isQueued) => {
      if (isQueued) results.push(result);
    });
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    await first.agent.send({ text: SUB_AGENT_PROMPT, request: { kind: 'implement-plan', subject: null, implementationId } });
    await waitUntil(
      'the approved parent answers before the child',
      () => summarize(first.conversation()).includes('build: Done.') && first.conversation().workingSubAgentIds.length > 0,
    );
    await first.agent.send({ text: LONG_PROMPT });
    await waitUntil('unrelated work reaches the provider', () => model.userTexts.includes(LONG_PROMPT));
    childReply.resolve();
    await waitUntil('the approved result reaches the inbox', () => results.length === 1);
    await first.agent.send({ text: 'Keep my queued message.' });
    const readInbox = await observeInbox();
    assert.ok((await readInbox()).some(({ id }) => id === results[0]?.inboxId));
    await first.agent.close();

    // Reopening first discards the old synthetic result, while preserving the original user message.
    const discarded: PlanResultReference[] = [];
    const second = await start({ queuedPlanResults: results }, (result, isQueued) => {
      if (!isQueued) discarded.push(result);
    });
    assert.deepEqual(discarded, results);
    assert.deepEqual(
      (await readInbox()).map(({ type }) => type),
      ['user'],
    );
    assert.deepEqual(
      second.conversation().waitingMessages.map(({ text }) => text),
      ['Keep my queued message.'],
    );
    await say(second, 'Resume the chat.');
    assert.ok(summarize(second.conversation()).includes('user: Keep my queued message.'));
    assert.ok(!model.userTexts.some((words) => words.includes('background-result')));
  });

  it('keeps implementation in progress during another round in the same child session', TEST_OPTIONS, async () => {
    // The parent sends a follow-up to the child session when its first result arrives.
    const firstReply = Promise.withResolvers<void>();
    const followUpReply = Promise.withResolvers<void>();
    const followUp = 'Check the totals again.';
    const followUpTool = { agent: 'general', description: 'Check the totals again', prompt: followUp, sessionID: '' };
    const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: async (words) => {
        if (words.endsWith(SUB_AGENT_TASK)) await firstReply.promise;
        if (words.endsWith(followUp)) await followUpReply.promise;
      },
      toolCalls: [{ text: /<background-result\b[^>]*description="Count"/, tool: 'subagent', input: followUpTool }],
    });
    const running = await start();
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    await running.agent.send({ text: SUB_AGENT_PROMPT, request: { kind: 'implement-plan', subject: null, implementationId } });
    await waitUntil('the first child ID is shown', () => findSubAgent(running.conversation()) !== null);
    followUpTool.sessionID = findSubAgent(running.conversation())!;
    firstReply.resolve();
    await waitUntil('the same child receives the follow-up', () => model.userTexts.some((words) => words.endsWith(followUp)));
    await waitUntil(
      'Build answers while the reused child works',
      () => summarize(running.conversation()).filter((line) => line === 'build: Done.').length >= 2,
    );
    await running.agent.send({ text: 'Say hello.' });
    await waitUntil(
      'an ordinary message answers while the same child is still working',
      () => summarize(running.conversation()).filter((line) => line === 'build: Done.').length >= 3,
    );

    // Build stays selected until the second result also finishes.
    assert.deepEqual(running.conversation().workingSubAgentIds, [followUpTool.sessionID]);
    assert.equal(findImplementationRequest(running.conversation(), implementationId), 'started');
    await assert.rejects(() => running.agent.switchAgent('plan'), new UserFacingError('errors.agents.planImplementationRunning'));
    followUpReply.resolve();
    await waitUntil(
      'the second result finishes the approved work',
      () => findImplementationRequest(running.conversation(), implementationId) === 'finished',
    );
  });

  it('adopts an existing child when an approved request sends it a follow-up after reopening', TEST_OPTIONS, async () => {
    // The child was created by ordinary chat on an earlier server.
    const reply = Promise.withResolvers<void>();
    const instruction = 'Continue the work in the existing child.';
    const task = 'Read the final count.';
    const input = { agent: 'general', description: 'Read final count', prompt: task, sessionID: '' };
    const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: async (words) => {
        if (words.endsWith(task)) await reply.promise;
      },
      toolCalls: [{ text: instruction, tool: 'subagent', input }],
    });
    const first = await start();
    await say(first, SUB_AGENT_PROMPT);
    input.sessionID = findSubAgent(first.conversation())!;
    assert.ok(input.sessionID);
    await first.agent.close();

    // The approved take-over of that child is active until its new result has been read.
    const running = await start();
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    await running.agent.send({ text: instruction, request: { kind: 'implement-plan', subject: null, implementationId } });
    await waitUntil('the existing child receives its approved work', () => model.userTexts.some((words) => words.endsWith(task)));
    await running.agent.send({ text: 'Say hello.' });
    await waitUntil(
      'the later chat has answered',
      () => summarize(running.conversation()).filter((line) => line === 'build: Done.').length >= 4,
    );
    assert.deepEqual(running.conversation().workingSubAgentIds, [input.sessionID]);
    await assert.rejects(() => running.agent.switchAgent('plan'), new UserFacingError('errors.agents.planImplementationRunning'));
    reply.resolve();
    await waitUntil(
      'the approved follow-up finishes',
      () => findImplementationRequest(running.conversation(), implementationId) === 'finished',
    );
  });

  it(
    'tells what it uses of its model, and what it costs with its sub-agents, which its next start reads the same',
    TEST_OPTIONS,
    async () => {
      const { start } = await setUp(BUNDLED_PROGRAM.binaryPath);
      const first = await start();
      await say(first, 'Say hello.');
      const afterOneAnswer = first.conversation().usage;
      await say(first, SUB_AGENT_PROMPT);
      await first.agent.close();

      const second = await start();
      await waitUntil('OpenCode lists its models', () => second.conversation().usage.contextLimit !== null);
      await waitUntil('devaim knows each cost', () => second.conversation().usage.cost === first.conversation().usage.cost);

      const contextTokens = STUB_TOKENS.input + STUB_TOKENS.output;
      assert.equal(afterOneAnswer.contextTokens, contextTokens);
      assert.ok(first.conversation().usage.cost > second.agent.conversation.usage.cost, 'The sub-agent costs something too.');
      assert.deepEqual(second.conversation().usage, first.conversation().usage);
      assert.deepEqual(first.conversation().usage, {
        contextTokens,
        contextLimit: STUB_LIMIT.context,
        cost: first.conversation().usage.cost,
      });
    },
  );

  it('knows when to keep its only list, and gives it to no sub-agent, whose steps are not those of the work', TEST_OPTIONS, async () => {
    const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, { config: { ...buildTodoConfig(), experimental: { todo: true } } });
    const started = await start();

    await say(started, SUB_AGENT_PROMPT);

    const describeLaunch = (words: string) => {
      const launch = model.launches.find(({ userText }) => userText.endsWith(words));
      return {
        tools: launch?.tools.filter((name) => name.startsWith('todo')),
        hasInstructions: launch?.instructions.includes('# The steps of your work'),
      };
    };
    assert.deepEqual(
      { agent: describeLaunch(SUB_AGENT_PROMPT), subAgent: describeLaunch(SUB_AGENT_TASK) },
      { agent: { tools: ['todo'], hasInstructions: true }, subAgent: { tools: [], hasInstructions: true } },
    );
  });

  it('tells which files its tools changed, in the folder where it worked then', TEST_OPTIONS, async () => {
    const { start, home, worktree } = await setUp(BUNDLED_PROGRAM.binaryPath);
    const otherWorktree = path.join(home, OTHER_WORKTREE);
    writeFiles(otherWorktree, { 'count.ts': 'export const count = 1;\n' });
    const first = await start();
    for (const prompt of [EDIT_PROMPT, WRITE_PROMPT, OVERWRITE_PROMPT, MOVE_PROMPT, EDIT_PROMPT]) await say(first, prompt);
    await first.agent.close();

    const second = await start();

    const changed = {
      kind: 'changed',
      diff: '@@ -1,1 +1,1 @@\n-export const count = 1;\n+export const count = 2;\n',
      lines: { added: 1, removed: 1 },
    };
    assert.deepEqual(listEdits(first.conversation()), [
      { ...changed, path: path.join(worktree, 'count.ts') },
      {
        kind: 'added',
        path: path.join(worktree, 'src/new.ts'),
        diff: '@@ -0,0 +1,1 @@\n+export const sent = 1;\n',
        lines: { added: 1, removed: 0 },
      },
      {
        kind: 'overwritten',
        path: path.join(worktree, 'count.ts'),
        diff: '@@ -1,1 +1,1 @@\n export const count = 3;\n',
        lines: { added: 0, removed: 0 },
      },
      { ...changed, path: path.join(otherWorktree, 'count.ts') },
    ]);
    assert.deepEqual(whatIsSaid(second.agent.conversation), whatIsSaid(first.conversation()));
  });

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
    await first.agent.send({ text: 'Say hello.' });
    await waitUntil('the agent works', () => model.userTexts.includes('Say hello.'));
    await first.agent.send({ text: 'Wait for me.' });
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
    await running.agent.send({ text: SUB_AGENT_PROMPT });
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

  it('gives what its sub-agent was asked, said and did, as it works and after a restart', TEST_OPTIONS, async () => {
    const subAgent = Promise.withResolvers<void>();
    const { start, worktree } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      waitToAnswer: async (text) => (text.includes(SUB_AGENT_EDIT_TASK) ? subAgent.promise : undefined),
    });
    const first = await start();
    await first.agent.send({ text: EDIT_BY_WORKER_PROMPT });
    await waitUntil('the agent has a sub-agent', () => findSubAgent(first.conversation()) !== null);
    const subAgentId = findSubAgent(first.conversation()) ?? '';
    await waitUntil('the sub-agent works', () => first.conversation().workingSubAgentIds.includes(subAgentId));
    const [asked] = await first.agent.readSubAgent(subAgentId);
    subAgent.resolve();
    await waitUntil('the agent is done', () => !first.conversation().isWorking);
    const atTheEnd = await first.agent.readSubAgent(subAgentId);
    await first.agent.close();

    const second = await start();
    const read = await second.agent.readSubAgent(subAgentId);

    assert.deepEqual(
      { said: atTheEnd.map(summarizeEntry), edits: listEdits({ ...first.conversation(), entries: atTheEnd }).map((edit) => edit.path) },
      { said: [`user: ${SUB_AGENT_EDIT_TASK}`, 'general: ', 'general: Done.'], edits: [path.join(worktree, 'count.ts')] },
    );
    // The agent itself, which works at the same time, is not one of them.
    assert.deepEqual({ asked, working: first.subAgentChanges, read }, { asked: atTheEnd[0], working: [[subAgentId], []], read: atTheEnd });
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
      await running.agent.send({ text: LONG_PROMPT });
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

  itParam(
    'gives the agents that talk with the user, the commands and the skills, and tells those that come later, in ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { start, worktree } = await setUp(binaryPath, { folder: PROJECT_CONFIG });
      const running = await start();
      const listAgents = () => running.conversation().choices.agents.map(({ id }) => id);
      const findCommand = (name: string) => running.conversation().choices.commands.find((command) => command.name === name);
      // OpenCode loads the folder a little after its start.
      await waitUntil('the choices of the project come', () => listAgents().includes('writer') && Boolean(findCommand('count')));

      writeFiles(worktree, { '.opencode/commands/late.md': '---\ndescription: Comes later\n---\nLate.\n' });
      if (binaryPath === BUNDLED_PROGRAM.binaryPath) await waitUntil('the new command comes', () => Boolean(findCommand('late')));

      assert.deepEqual(listAgents().toSorted(), ['build', 'plan', 'writer']);
      assert.deepEqual(
        [findCommand('greet'), findCommand('count')],
        [
          { kind: 'command', name: 'greet', description: 'Greets' },
          { kind: 'skill', name: 'count', description: 'Counts' },
        ],
      );
    },
    TEST_OPTIONS,
  );

  itParam(
    'answers as the agent that the user chose, and still does after its next start, in ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { start } = await setUp(binaryPath);
      const first = await start();
      await first.agent.switchAgent('plan');
      await say(first, 'Say hello.');
      await first.agent.close();

      const second = await start();

      const { agentId } = first.conversation();
      assert.deepEqual(
        { said: summarize(first.conversation()), agentId, kept: second.agent.conversation.agentId },
        { said: ['user: Say hello.', 'plan: Done.'], agentId: 'plan', kept: 'plan' },
      );
    },
    TEST_OPTIONS,
  );

  itParam(
    'reads a command, a skill, the files of the project and those of the user, in ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { start } = await setUp(binaryPath, { folder: PROJECT_CONFIG });
      const running = await start();
      await waitUntil('the choices of the project come', () =>
        running.conversation().choices.commands.some(({ name }) => name === 'count'),
      );
      const answered = (count: number) =>
        waitUntil('the agent answers', () => running.conversation().entries.length === count && !running.conversation().isWorking);

      await running.agent.runCommand({ name: 'greet', words: 'Eve and Bob' });
      await answered(2);
      await running.agent.send({ text: '/count the invitations', skillId: 'count' });
      await answered(4);
      await running.agent.send({
        text: 'Read the brief first. See @count.ts',
        writtenText: 'See @count.ts',
        files: [
          { kind: 'project-file', path: 'count.ts' },
          { kind: 'upload', name: 'notes.txt', mimeType: 'text/plain', content: Buffer.from('Count twice.').toString('base64') },
        ],
      });
      await answered(6);
      await running.agent.close();
      const again = await start();

      const messages = running.conversation().entries.flatMap((entry) => (entry.kind === 'user-message' ? [entry] : []));
      assert.deepEqual(
        messages.map(({ text, attachments }) => ({ text, attachments })),
        [
          { text: 'Greet Eve and Bob now.', attachments: [] },
          { text: '/count the invitations', attachments: [] },
          { text: 'See @count.ts', attachments: [{ kind: 'file', name: 'notes.txt' }] },
        ],
      );
      assert.deepEqual(again.agent.conversation.entries, running.conversation().entries);
    },
    TEST_OPTIONS,
  );

  it('gives the model the instructions of a skill, and the content of the files with the text', TEST_OPTIONS, async () => {
    const { start, model } = await setUp(BUNDLED_PROGRAM.binaryPath, { folder: PROJECT_CONFIG });
    const running = await start();
    await waitUntil('the skill comes', () => running.conversation().choices.commands.some(({ name }) => name === 'count'));

    await say(running, '/count the invitations', { skillId: 'count' });
    await say(running, 'Read the brief first. See @count.ts', {
      writtenText: 'See @count.ts',
      files: [
        { kind: 'project-file', path: 'count.ts' },
        { kind: 'upload', name: 'notes.txt', mimeType: 'text/plain', content: Buffer.from('Count twice.').toString('base64') },
      ],
    });

    const [skill = '', files = ''] = model.userTexts.filter((text) => /invitations|brief/.test(text) && !text.includes(TITLE_REQUEST));
    assert.match(skill, /Count each one once\.[\s\S]*\/count the invitations/);
    assert.match(files, /^Read the brief first\. See @count\.ts/);
    assert.match(files, /export const count = 1;/);
    assert.match(files, /Count twice\./);
  });

  itParam(
    'refuses ${value.title}, and says which one, in ${value.name}',
    OPENCODE_PROGRAMS.flatMap((program) => [
      {
        ...program,
        title: 'a file that is gone',
        act: (agent: RunningAgent) => agent.send({ text: 'See @gone file.ts', files: [{ kind: 'project-file', path: 'gone file.ts' }] }),
        error: new UserFacingError('errors.agents.fileUnreadable', { file: 'gone file.ts' }),
      },
      {
        ...program,
        title: 'files that are too large together',
        act: (agent: RunningAgent) => agent.send({ text: 'See this.', files: [LARGE_UPLOAD, LARGE_UPLOAD] }),
        error: new UserFacingError('errors.agents.filesTooLarge'),
      },
      {
        ...program,
        title: 'a command that is gone',
        act: (agent: RunningAgent) => agent.runCommand({ name: 'nope', words: '' }),
        error: new UserFacingError('errors.agents.commandGone', { command: 'nope' }),
      },
    ]),
    async ({ binaryPath, act, error }) => {
      const { start } = await setUp(binaryPath);
      const running = await start();

      await assert.rejects(() => act(running.agent), error);
      await setTimeout(LATE_START_MS);

      assert.deepEqual(
        { entries: running.conversation().entries, isWorking: running.conversation().isWorking },
        { entries: [], isWorking: false },
      );
    },
    TEST_OPTIONS,
  );

  itParam(
    'finds the files and the folders of the project, in ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { start, worktree } = await setUp(binaryPath, { folder: { 'src/invitations/total.ts': '' } });
      // As each project has. Elsewhere, OpenCode finds nothing for no words.
      runGit(worktree, 'init', '-q');
      const { agent } = await start();

      const all = await agent.findFiles('');
      const found = await agent.findFiles('invitations');
      const [close, far] = [await agent.findFiles('SrcTot'), await agent.findFiles('alice')];

      assert.deepEqual(
        all.map(({ path: filePath }) => filePath).toSorted(),
        ['count.ts', 'src/', 'src/invitations/', 'src/invitations/total.ts'],
        'The project itself is no choice.',
      );
      assert.deepEqual(
        { far, isFound: close.some(({ path: filePath }) => filePath === 'src/invitations/total.ts') },
        { far: [], isFound: true },
      );
      assert.deepEqual(
        found.toSorted((one, other) => one.path.length - other.path.length),
        [
          { kind: 'folder', path: 'src/invitations/' },
          { kind: 'file', path: 'src/invitations/total.ts' },
        ],
      );
    },
    TEST_OPTIONS,
  );

  itParam(
    'changes no file as the plan agent ${value.how}, and asks for nothing, with a rule of the user that says to ${value.effect} for everything',
    ['ask', 'allow'].flatMap((effect) => [
      { effect, how: 'by itself', prompt: EDIT_PROMPT, calls: ['edit failed'] },
      { effect, how: 'through a sub-agent that works', prompt: EDIT_BY_WORKER_PROMPT, calls: ['subagent failed'] },
      { effect, how: 'through a sub-agent that searches', prompt: EDIT_BY_SEARCHER_PROMPT, calls: ['subagent done'] },
    ]),
    async ({ effect, prompt, calls }) => {
      const permissions = [{ action: '*', resource: '*', effect }];
      const { start, home, worktree } = await setUp(BUNDLED_PROGRAM.binaryPath, {
        config: buildOpencodeConfig({ isForConversation: true }),
      });
      writeFiles(home, { '.config/opencode/opencode.json': JSON.stringify({ permissions }) });
      const running = await start();
      await running.agent.switchAgent('plan');

      await say(running, prompt);

      const parts = running.conversation().entries.flatMap((entry) => (entry.kind === 'agent-step' ? entry.parts : []));
      assert.deepEqual(
        parts.flatMap((part) => (part.kind === 'tool-call' ? [`${part.toolName} ${part.status}`] : [])),
        calls,
      );
      assert.equal(fs.readFileSync(path.join(worktree, 'count.ts'), 'utf8'), 'export const count = 1;\n');
    },
    TEST_OPTIONS,
  );

  it('goes on with the most that a message can take, which OpenCode sends back whole', TEST_OPTIONS, async () => {
    const { start } = await setUp(BUNDLED_PROGRAM.binaryPath);
    const running = await start();
    // The model gets a PDF as a file. A text of this size would be too long for it.
    const content = Buffer.concat([Buffer.from('%PDF-1.7'), Buffer.alloc(MAX_MESSAGE_FILES_BYTES - 8)]).toString('base64');

    await say(running, 'See this.', { files: [{ kind: 'upload', name: 'report.pdf', mimeType: 'application/pdf', content }] });

    assert.deepEqual(
      { said: summarize(running.conversation()), ends: running.countEnds() },
      { said: ['user: See this.', 'build: Done.'], ends: 0 },
    );
  });

  it('goes on after it read a video larger than what the client of OpenCode takes in one event', TEST_OPTIONS, async () => {
    const { start, worktree } = await setUp(BUNDLED_PROGRAM.binaryPath);
    fs.writeFileSync(
      path.join(worktree, 'clip.mp4'),
      Buffer.concat([Buffer.from('\0\0\0\x18ftypmp42', 'latin1'), Buffer.alloc(LARGE_VIDEO_BYTES)]),
    );
    const running = await start();

    await say(running, READ_VIDEO_PROMPT);

    const parts = running.conversation().entries.flatMap((entry) => (entry.kind === 'agent-step' ? entry.parts : []));
    assert.deepEqual(
      parts.map((part) => (part.kind === 'tool-call' ? `${part.toolName} ${part.status}: ${part.output}` : part.kind)),
      ['read done: Video read successfully', 'text'],
    );
    assert.equal(running.countEnds(), 0);
  });

  itParam(
    'gives the content of the media that the conversation holds, on ${value.name}',
    [
      { ...FAKE_PROGRAM, prompt: 'Take a screenshot.', given: { mimeType: 'image/png', isPicture: true } },
      { ...BUNDLED_PROGRAM, prompt: READ_VIDEO_PROMPT, given: { mimeType: 'video/mp4', isPicture: false } },
    ],
    async ({ binaryPath, prompt, given }) => {
      const { start, worktree } = await setUp(binaryPath);
      fs.writeFileSync(path.join(worktree, 'clip.mp4'), SMALL_VIDEO);
      const running = await start();
      const sent = { name: 'pasted.png', mimeType: 'image/png', content: SMALL_PICTURE.toString('base64') };

      await say(running, prompt, { files: [{ kind: 'upload', ...sent }] });

      const [attached, fromTool] = listMedia(running.conversation());
      const read = await Promise.all([attached, fromTool].map((media) => running.agent.readMedia(media?.id ?? '')));
      assert.deepEqual(read[0], { mimeType: 'image/png', content: SMALL_PICTURE });
      assert.equal(read[1]?.mimeType, given.mimeType);
      if (!given.isPicture) assert.deepEqual(read[1]?.content, SMALL_VIDEO);
      // The next start of the agent names them the same way.
      await running.agent.close();
      const again = await start();
      assert.deepEqual(listMedia(again.conversation()), [attached, fromTool]);
      assert.deepEqual(await again.agent.readMedia(attached?.id ?? ''), read[0]);
    },
    TEST_OPTIONS,
  );

  itParam(
    'gives the content of a picture that waits, and nothing once the user took it back, on ${value.name}',
    [FAKE_PROGRAM, BUNDLED_PROGRAM],
    async ({ binaryPath }) => {
      const { start } = await setUp(binaryPath, { waitToAnswer: waitForeverOn(LONG_PROMPT) });
      const running = await start();
      await running.agent.send({ text: LONG_PROMPT });
      await waitUntil('the agent works', () => running.conversation().entries.length > 0 && running.conversation().isWorking);
      const content = SMALL_PICTURE.toString('base64');
      await running.agent.send({ text: 'And this.', files: [{ kind: 'upload', name: 'pasted.png', mimeType: 'image/png', content }] });
      await waitUntil('the message waits', () => running.conversation().waitingMessages.length > 0);
      const [message] = running.conversation().waitingMessages;
      const [media] = message?.attachments ?? [];
      const id = media && 'id' in media ? media.id : '';

      const waiting = await running.agent.readMedia(id);
      await running.agent.takeBack(message?.id ?? '');
      const takenBack = await running.agent.readMedia(id);

      assert.deepEqual([waiting, takenBack], [{ mimeType: 'image/png', content: SMALL_PICTURE }, null]);
    },
    TEST_OPTIONS,
  );

  it('gives nothing for a media file that the conversation does not hold', TEST_OPTIONS, async () => {
    const { start, sessionId } = await setUp(BUNDLED_PROGRAM.binaryPath);
    const running = await start();
    await say(running, READ_PROMPT, { files: [{ ...LARGE_UPLOAD, content: 'QUJD' }] });
    const [message, step] = running.conversation().entries;

    const read = await Promise.all(
      [
        ...['', '%E0%A4%A', sessionId, `ses_gone/${message?.id}/0`],
        ...['msg_missing/0', `${message?.id}/0`, `${message?.id}/7`, `${step?.id}/call/0`, `${step?.id}/0`].map(
          (place) => `${sessionId}/${place}`,
        ),
      ].map(running.agent.readMedia),
    );

    assert.deepEqual(new Set(read), new Set([null]));
  });

  it('names a picture that OpenCode cannot read', TEST_OPTIONS, async () => {
    const { start } = await setUp(BUNDLED_PROGRAM.binaryPath);
    const { agent } = await start();
    const content = Buffer.from(`\x89PNG\r\n\x1a\n${'broken'.repeat(20)}`, 'latin1').toString('base64');

    const act = () => agent.send({ text: 'See this.', files: [{ kind: 'upload', name: '50% off.png', mimeType: 'image/png', content }] });

    await assert.rejects(act, new UserFacingError('errors.agents.fileUnreadable', { file: '50% off.png' }));
  });

  it('goes back to its model after a command that has another one, unless the user chose one since', TEST_OPTIONS, async () => {
    const { start } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      folder: { '.opencode/commands/other.md': '---\ndescription: Another model\nmodel: stub/other\n---\nSay it $ARGUMENTS.\n' },
    });
    const running = await start();
    await waitUntil('the command comes', () => running.conversation().choices.commands.some(({ name }) => name === 'other'));
    await running.agent.switchModel({ providerID: 'stub', id: 'model' });
    const answered = (count: number) =>
      waitUntil('the agent answers', () => running.conversation().entries.length === count && !running.conversation().isWorking);

    await running.agent.runCommand({ name: 'other', words: 'once' });
    await answered(2);
    await say(running, 'Go on.');
    await running.agent.runCommand({ name: 'other', words: 'twice' });
    await answered(6);
    await running.agent.switchModel({ providerID: 'stub', id: 'other' });
    await say(running, 'Go on again.');

    const models = running.conversation().entries.flatMap((entry) => (entry.kind === 'agent-step' ? [entry.model] : []));
    assert.deepEqual(models, ['stub/other', 'stub/model', 'stub/other', 'stub/other']);
  });

  it('stops waiting for a command that runs a program first, as the user stops it', TEST_OPTIONS, async () => {
    const { start } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      folder: { '.opencode/commands/slow.md': '---\ndescription: Slow\n---\nThe tests say: !`sleep 30`\n' },
    });
    const running = await start();
    await waitUntil('the command comes', () => running.conversation().choices.commands.some(({ name }) => name === 'slow'));

    const running30Seconds = running.agent.runCommand({ name: 'slow', words: '' });
    const outcome = assert.rejects(running30Seconds, new UserFacingError('errors.agents.commandStopped', { command: 'slow' }));
    await waitUntil('the agent works', () => running.conversation().isWorking);
    await setTimeout(LATE_START_MS);
    await running.agent.stop();

    await outcome;
    assert.deepEqual(
      { entries: running.conversation().entries, isWorking: running.conversation().isWorking },
      { entries: [], isWorking: false },
    );
  });

  it('says nothing in the log of the choices that it reads as devaim closes it', TEST_OPTIONS, async (context) => {
    const { start, variables } = await setUp(FAKE_PROGRAM.binaryPath);
    // The agent closes while OpenCode still answers.
    variables.DEVAIM_FAKE_OPENCODE_SLOW_ROUTE = 'GET /api/skill';
    const running = await start();
    const warn = context.mock.method(console, 'warn', () => {});

    await say(running, 'Change the skills.');
    await running.agent.close();
    await setTimeout(LATE_END_MS);

    assert.deepEqual(
      warn.mock.calls.map(({ arguments: words }) => words),
      [],
    );
  });

  it('tells that it ended when devaim closes it before a command gave its message', TEST_OPTIONS, async () => {
    const { start } = await setUp(BUNDLED_PROGRAM.binaryPath, {
      folder: { '.opencode/commands/slow.md': '---\ndescription: Slow\n---\nThe tests say: !`sleep 30`\n' },
    });
    const running = await start();
    await waitUntil('the command comes', () => running.conversation().choices.commands.some(({ name }) => name === 'slow'));

    const outcome = assert.rejects(running.agent.runCommand({ name: 'slow', words: '' }), new UserFacingError('errors.agents.agentEnded'));
    await setTimeout(LATE_START_MS);
    await running.agent.close();

    await outcome;
  });

  it('tells the user when it does not stop', TEST_OPTIONS, async () => {
    const { start, variables } = await setUp(FAKE_PROGRAM.binaryPath, { stopTimeoutMs: 200 });
    variables.DEVAIM_FAKE_OPENCODE_IGNORES_STOP = '1';
    const running = await start();
    await running.agent.send({ text: LONG_PROMPT });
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

  it('finds the files of the folder where it went, after a restart too', TEST_OPTIONS, async () => {
    const { start, home } = await setUp(BUNDLED_PROGRAM.binaryPath);
    writeFiles(path.join(home, OTHER_WORKTREE), { 'total.ts': 'export const total = 1;\n' });
    const first = await start();
    await say(first, MOVE_PROMPT);
    await first.agent.close();

    const second = await start();
    const files = await second.agent.findFiles('total');

    assert.deepEqual(files, [{ kind: 'file', path: 'total.ts' }]);
  });

  it('reopens history after a secondary worktree disappears without allowing approval from a fallback agent', TEST_OPTIONS, async () => {
    // The saved session was moved to a secondary worktree that no longer exists.
    const { start, home, opencode, sessionId, model } = await setUp(BUNDLED_PROGRAM.binaryPath);
    const first = await start();
    await say(first, 'Before moving.');
    await first.agent.close();
    const formerWorktree = path.join(home, 'deleted-worktree');
    fs.mkdirSync(formerWorktree);
    await opencode.moveSession(sessionId, formerWorktree);
    fs.rmdirSync(formerWorktree);

    // History stays readable, but the missing config is not proof that Build can take the request.
    const reopened = await start();
    assert.deepEqual(summarize(reopened.conversation()), ['user: Before moving.', 'build: Done.']);
    const text = 'Implement the approved plan.';
    const request = { kind: 'implement-plan', subject: null, implementationId: 'c61bf832-59e7-48d3-83fd-5336dee2ad32' } as const;
    await assert.rejects(() => reopened.agent.send({ text, request }), /404.*\/api\/config/);
    assert.equal(model.userTexts.includes(text), false);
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
      await running.agent.send({ text: SUB_AGENT_PROMPT });
      await waitUntil('the agent has answered', () => summarize(running.conversation()).includes('build: Done.'));
      await waitUntil('the sub-agent works', () => model.userTexts.some((text) => text.includes(SUB_AGENT_TASK)));
      if (isAgentWorking) {
        await running.agent.send({ text: LONG_PROMPT });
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
      await running.agent.send({ text: 'Forget me.' });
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
        await running.agent.send({ text: 'Do this instead.' });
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
    await running.agent.send({ text: 'Do this instead.' });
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
      { input: request.kind === 'permission' && request.input, requests: running.conversation().requests },
      { input: ASKED_COMMAND.input, requests: [] },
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
    await running.agent.send({ text: 'Do this instead.' });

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
    await assert.rejects(() => running.agent.send({ text: 'Say hello.' }), new UserFacingError('errors.agents.agentEnded'));

    await running.agent.close();
    await setTimeout(LATE_END_MS);

    assert.equal(running.countEnds(), 0);
  });

  it('ends its server when only the events end, as devaim could not follow it', TEST_OPTIONS, async () => {
    const { start, variables } = await setUp(FAKE_PROGRAM.binaryPath);
    variables.DEVAIM_FAKE_OPENCODE_LOSES_EVENTS = '1';
    const running = await start();

    // The server can end before it answers.
    await running.agent.send({ text: 'Say hello.' }).catch(() => {});
    await waitUntil('devaim hears of the end', () => running.countEnds() > 0);

    await assert.rejects(() => running.agent.send({ text: 'Say it again.' }), new UserFacingError('errors.agents.agentEnded'));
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

      await assert.rejects(act, new UserFacingError('errors.agents.conversationGone'));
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
  // The sub-agents that work, each time that devaim was told of them.
  subAgentChanges: string[][];
  directories: string[];
  countEnds(): number;
}

// A project with a session, in a home of its own, on a model that calls a tool when a prompt says so.
async function setUp(
  binaryPath: string,
  {
    waitToAnswer,
    folder = {},
    config = ASKING_CONFIG,
    toolCalls = [],
    ...timeouts
  }: {
    waitToAnswer?: (text: string) => Promise<void>;
    // The files of the project, by path.
    folder?: Record<string, string>;
    config?: Record<string, unknown>;
    toolCalls?: ToolCall[];
    eventsTimeoutMs?: number;
    stopTimeoutMs?: number;
  } = {},
) {
  const home = createTemporaryDirectory();
  const worktree = path.join(home, 'worktree');
  fs.mkdirSync(worktree);
  writeFiles(worktree, { 'count.ts': 'export const count = 1;\n', ...folder });
  const model = await startStubModel({ toolCalls: [...toolCalls, ...TOOL_CALLS], refusals: REFUSALS, waitToAnswer });
  const configContent = JSON.stringify({ ...model.config, ...config });
  const variables: Record<string, string> = { ...buildHomeVariables(home), ...model.environment };
  const environment = () => variables;
  const opencode = createTestOpencode({ binaryPath, homedir: home, environment, fetchInitialConfigContent: async () => configContent });
  const sessionId = await opencode.createSession(worktree, null);
  const harness = createOpencodeHarness({ binaryPath, environment, databaseGate: createOpencodeDatabaseGate(), ...timeouts });
  const start = async (
    launch: Partial<Pick<AgentLaunch, 'sessionId' | 'queuedPlanResults'>> = {},
    onPlanResult?: AgentHandlers['onPlanResult'],
  ): Promise<StartedAgent> => {
    let conversation: Conversation | null = null;
    let endCount = 0;
    const directories: string[] = [];
    const workChanges: boolean[] = [];
    const subAgentChanges: string[][] = [];
    const onChange = (change: ConversationChange) => {
      assert.ok(conversation, 'No change comes before the conversation.');
      conversation = applyConversationChange(conversation, change);
      if (change.kind === 'work-changed') workChanges.push(change.isWorking);
      if (change.kind === 'sub-agents-changed') subAgentChanges.push(change.workingSubAgentIds);
    };
    const agent = await harness.start(
      { directory: worktree, sessionId, configContent, ...launch },
      { onChange, onPlanResult, onMove: (directory) => void directories.push(directory), onEnd: () => (endCount += 1) },
    );
    after(() => agent.close());
    conversation = agent.conversation;
    return {
      agent,
      conversation: () => conversation ?? agent.conversation,
      workChanges,
      subAgentChanges,
      directories,
      countEnds: () => endCount,
    };
  };
  const observeInbox = async () => {
    const observer = await startOpencodeServerSession({
      binaryPath,
      cwd: worktree,
      env: variables,
      databaseGate: createOpencodeDatabaseGate(),
    });
    after(() => observer.close());
    return () => observer.api.session.inbox.list({ sessionID: sessionId });
  };
  return { start, home, worktree, sessionId, model, variables, opencode, observeInbox };
}

function writeFiles(directory: string, files: Record<string, string>): void {
  for (const [filePath, content] of Object.entries(files)) {
    const file = path.join(directory, filePath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

// Sends a message, and waits until the agent has done what it asks.
async function say({ agent, conversation }: StartedAgent, text: string, more: Partial<AgentMessage> = {}): Promise<void> {
  const { length } = conversation().entries;
  await agent.send({ text, ...more });
  await waitUntil(`the agent answers "${text}"`, () => conversation().entries.length > length + 1 && !conversation().isWorking);
}

// Sends a message that has the agent ask something, and gives what it asks.
async function askUser({ agent, conversation }: StartedAgent, text: string): Promise<AgentRequest> {
  await agent.send({ text });
  await waitUntil('the agent asks', () => conversation().requests.length > 0);
  const [request] = conversation().requests;
  assert.ok(request);
  return request;
}

// The model never answers a message with one of these texts.
function waitForeverOn(...texts: string[]): (text: string) => Promise<void> {
  return (text) => (texts.some((one) => text.includes(one)) ? new Promise(() => {}) : Promise.resolve());
}

// OpenCode gives the choices and the limit of the model a little after its start, with changes of their own. The time of the last work is
// that of one start.
function whatIsSaid({ choices: _choices, usage: _usage, lastRun: _lastRun, ...said }: Conversation) {
  return said;
}

function buildTodoConfig(): Record<string, unknown> {
  const { pluginUrl, instructionsPath } = shipTodoTool(path.join(createTemporaryDirectory(), 'devaim-todo'));
  return { plugins: [pluginUrl], instructions: [instructionsPath] };
}

function listCalls({ entries }: Conversation): string[] {
  const parts = entries.flatMap((entry) => (entry.kind === 'agent-step' ? entry.parts : []));
  return parts.flatMap((part) => (part.kind === 'tool-call' ? [part.toolName] : []));
}

function listMedia({ entries }: Conversation): ConversationMedia[] {
  return entries.flatMap((entry) => {
    if (entry.kind === 'user-message') return entry.attachments.flatMap((file) => (file.kind === 'file' ? [] : [file]));
    return entry.kind === 'agent-step' ? entry.parts.flatMap((part) => (part.kind === 'tool-call' ? part.media : [])) : [];
  });
}

function listEdits({ entries }: Conversation): FileEdit[] {
  return entries.flatMap((entry) =>
    entry.kind === 'agent-step' ? entry.parts.flatMap((part) => (part.kind === 'tool-call' ? part.edits : [])) : [],
  );
}

function listRequests({ entries }: Conversation): (DevaimRequest | null)[] {
  return entries.flatMap((entry) => (entry.kind === 'user-message' ? [entry.request] : []));
}

function findSubAgent({ entries }: Conversation): string | null {
  const parts = entries.flatMap((entry) => (entry.kind === 'agent-step' ? entry.parts : []));
  return parts.map((part) => (part.kind === 'tool-call' ? part.subAgentId : null)).find((id) => id !== null) ?? null;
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
