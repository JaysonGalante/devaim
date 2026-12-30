import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SessionInboxInfo, SessionMessageInfo } from '@opencode/client';
import type { ConversationChange, ConversationEntry } from '#shared/contract';
import { OPENCODE_EVENT_TIME, generateConversationEvent } from '#test-support/generators/opencode-api.ts';
import { itParam } from '#test-support/it-param.ts';
import {
  type ConversationEvent,
  buildMessageMetadata,
  createConversationFollower,
  describeSessionMessages,
  listWaitingMessages,
} from './opencode-conversation.ts';
import { followImplementationExecutions } from './opencode-implementation-state.ts';

const NOW = '2026-12-27T10:00:00.000Z';
const SOON = '2026-12-27T10:00:01.000Z';
const LATER = '2026-12-27T10:00:06.000Z';
const TIME = { created: OPENCODE_EVENT_TIME };
const STEP = { assistantMessageID: 'msg_step' };
const TOKENS = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
const LOST = { type: 'provider.transport', message: 'The connection was lost.' };
const SILENT = { type: 'provider.unknown', message: ' ' };
const STOPPED = { type: 'aborted', message: 'Step interrupted' };
const DIRECTORY = '/worktrees/project';
const PLACE = { sessionID: 'ses_1', directory: DIRECTORY };
const EDIT_METADATA = {
  files: [
    { file: 'count.ts', patch: '--- count.ts\n+++ count.ts\n@@ -1,1 +1,1 @@\n-1\n+2\n', status: 'modified', additions: 1, deletions: 1 },
  ],
};
const COUNT_DIFF = { kind: 'changed', diff: '@@ -1,1 +1,1 @@\n-1\n+2\n', lines: { added: 1, removed: 1 } };

const describeEvent = (event: ConversationEvent) => createConversationFollower(() => DIRECTORY).follow(event);
const describeMessage = (message: SessionMessageInfo) => describeSessionMessages([message], PLACE)[0] ?? null;

describe('createConversationFollower', () => {
  itParam(
    'tells of ${value.title}',
    [
      {
        title: 'a message that the user sent',
        event: generateConversationEvent('session.inbox.enqueued', {
          inboxID: 'msg_1',
          item: { type: 'user', payload: { text: 'Fix the count.' }, delivery: 'steer' },
        }),
        change: {
          kind: 'message-sent',
          message: { kind: 'user-message', id: 'msg_1', text: 'Fix the count.', attachments: [], request: null },
        },
      },
      {
        title: 'another agent for the next message',
        event: generateConversationEvent('session.agent.selected', { agent: 'plan', previous: 'build' }),
        change: { kind: 'agent-switched', agentId: 'plan' },
      },
      {
        title: 'a message that the agent reads',
        event: generateConversationEvent('session.inbox.delivered', { inboxID: 'msg_1' }),
        change: { kind: 'message-read', messageId: 'msg_1' },
      },
      {
        title: 'a message that the user took back',
        event: generateConversationEvent('session.inbox.cancelled', { inboxID: 'msg_1' }),
        change: { kind: 'message-taken-back', messageId: 'msg_1' },
      },
      {
        title: 'a step, with the effort of its model',
        event: generateConversationEvent('session.step.started', {
          ...STEP,
          agent: 'build',
          model: { providerID: 'anthropic', id: 'claude-sonnet-5-6', variant: 'high' },
          started: OPENCODE_EVENT_TIME,
        }),
        change: { kind: 'entry-added', entry: buildStep({ variant: 'high' }) },
      },
      {
        title: 'a step that broke off',
        event: generateConversationEvent('session.step.failed', { ...STEP, error: LOST }),
        change: { kind: 'step-failed', stepId: 'msg_step', failure: 'The connection was lost.' },
      },
      {
        title: 'a text that starts',
        event: generateConversationEvent('session.text.started', { ...STEP, ordinal: 1 }),
        change: { kind: 'part-added', stepId: 'msg_step', part: { kind: 'text', id: 'text-1', text: '' } },
      },
      {
        title: 'more of a text',
        event: generateConversationEvent('session.text.delta', { ...STEP, ordinal: 1, delta: 'The ' }),
        change: { kind: 'text-added', stepId: 'msg_step', partId: 'text-1', text: 'The ' },
      },
      {
        title: 'the whole text',
        event: generateConversationEvent('session.text.ended', { ...STEP, ordinal: 1, text: 'The count.' }),
        change: { kind: 'text-ended', stepId: 'msg_step', partId: 'text-1', text: 'The count.', endedAt: NOW },
      },
      {
        title: 'a thought that starts',
        event: generateConversationEvent('session.reasoning.started', { ...STEP, ordinal: 1 }),
        change: {
          kind: 'part-added',
          stepId: 'msg_step',
          part: { kind: 'thought', id: 'thought-1', text: '', startedAt: NOW, endedAt: null },
        },
      },
      {
        title: 'more of a thought',
        event: generateConversationEvent('session.reasoning.delta', { ...STEP, ordinal: 1, delta: 'I look' }),
        change: { kind: 'text-added', stepId: 'msg_step', partId: 'thought-1', text: 'I look' },
      },
      {
        title: 'the whole thought',
        event: generateConversationEvent('session.reasoning.ended', { ...STEP, ordinal: 1, text: 'I look at it.' }),
        change: { kind: 'text-ended', stepId: 'msg_step', partId: 'thought-1', text: 'I look at it.', endedAt: NOW },
      },
      {
        title: 'a tool call that the agent writes',
        event: generateConversationEvent('session.tool.input.started', { ...STEP, id: 'call_1', name: 'read' }),
        change: {
          kind: 'part-added',
          stepId: 'msg_step',
          part: {
            kind: 'tool-call',
            id: 'call_1',
            toolName: 'read',
            status: 'being-written',
            input: {},
            output: '',
            media: [],
            edits: [],
            subAgentId: null,
          },
        },
      },
      {
        title: 'a tool that starts',
        event: generateConversationEvent('session.tool.called', { ...STEP, id: 'call_1', input: { path: 'count.ts' }, executed: false }),
        change: {
          kind: 'tool-call-changed',
          stepId: 'msg_step',
          toolCallId: 'call_1',
          changes: { status: 'running', input: { path: 'count.ts' } },
        },
      },
      {
        title: 'what a tool says, and the media that it gives, without their content',
        event: generateConversationEvent('session.tool.success', {
          ...STEP,
          id: 'call_1',
          content: [
            { type: 'text', text: 'Read 2 lines' },
            { type: 'file', uri: 'data:image/png;base64,AAAA', mime: 'image/png' },
            { type: 'text', text: 'Exit code: 0' },
            { type: 'file', uri: 'data:video/mp4,', mime: 'video/mp4', name: 'demo.mp4' },
            { type: 'file', uri: 'data:application/pdf;base64,AAAA', mime: 'application/pdf' },
            { type: 'file', uri: 'file:///worktree/home.png', mime: 'image/png' },
          ],
          executed: false,
        }),
        change: {
          kind: 'tool-call-changed',
          stepId: 'msg_step',
          toolCallId: 'call_1',
          changes: {
            status: 'done',
            output: 'Read 2 lines\nExit code: 0',
            media: [
              { kind: 'image', id: 'ses_1/msg_step/call_1/1', name: null },
              { kind: 'video', id: 'ses_1/msg_step/call_1/3', name: 'demo.mp4' },
            ],
            edits: [],
            subAgentId: null,
          },
        },
      },
      {
        title: 'why a tool failed',
        event: generateConversationEvent('session.tool.failed', {
          ...STEP,
          id: 'call_1',
          error: { type: 'tool.execution', message: 'No such file.' },
          content: [{ type: 'file', uri: 'data:image/png;base64,AAAA', mime: 'image/png' }],
          executed: false,
        }),
        change: {
          kind: 'tool-call-changed',
          stepId: 'msg_step',
          toolCallId: 'call_1',
          changes: { status: 'failed', output: 'No such file.', media: [{ kind: 'image', id: 'ses_1/msg_step/call_1/0', name: null }] },
        },
      },
      {
        title: 'a run that the user stopped',
        event: generateConversationEvent('session.execution.interrupted', { reason: 'user' }),
        change: { kind: 'entry-added', entry: { kind: 'stopped-run', id: 'evt_1' } },
      },
      {
        title: 'a run that failed',
        event: generateConversationEvent('session.execution.failed', { error: LOST }),
        change: { kind: 'entry-added', entry: { kind: 'failed-run', id: 'evt_1', reason: 'The connection was lost.' } },
      },
      {
        title: 'the kind of a failure that has no message',
        event: generateConversationEvent('session.execution.failed', { error: SILENT }),
        change: { kind: 'entry-added', entry: { kind: 'failed-run', id: 'evt_1', reason: 'provider.unknown' } },
      },
      {
        title: 'a summary of what came before',
        event: generateConversationEvent('session.compaction.ended', { reason: 'auto', text: 'The user fixes a count.' }),
        change: { kind: 'entry-added', entry: { kind: 'summary', id: 'evt_1' } },
      },
    ] satisfies { title: string; event: ConversationEvent; change: ConversationChange }[],
    ({ event, change }) => {
      const described = describeEvent(event);

      assert.deepEqual(described, change);
    },
  );

  itParam(
    'says nothing of ${value.title}',
    [
      {
        title: 'what OpenCode itself sends to the agent, such as the answer of a sub-agent',
        event: generateConversationEvent('session.inbox.enqueued', {
          inboxID: 'msg_1',
          item: { type: 'synthetic', payload: { text: '<background-result>' }, delivery: 'steer' },
        }),
      },
      {
        title: 'a step that the user stopped, as the end of the run tells it',
        event: generateConversationEvent('session.step.failed', { ...STEP, error: STOPPED }),
      },
    ],
    ({ event }) => {
      const described = describeEvent(event);

      assert.equal(described, null);
    },
  );

  it('tells which files a call changed, by what the agent asked, in the folder where it works then', () => {
    let directory = DIRECTORY;
    const follower = createConversationFollower(() => directory);
    const callTool = (name: string, input: Record<string, unknown>, text: string) => {
      const call = { ...STEP, id: 'call_1' };
      follower.follow(generateConversationEvent('session.tool.input.started', { ...call, name }));
      follower.follow(generateConversationEvent('session.tool.called', { ...call, input, executed: false }));
      return follower.follow(
        generateConversationEvent('session.tool.success', {
          ...call,
          content: [{ type: 'text', text }],
          metadata: EDIT_METADATA,
          executed: false,
        }),
      );
    };

    const written = callTool('write', { path: 'new.ts', content: '1\n' }, 'Created file successfully: new.ts');
    directory = '/worktrees/other';
    const edited = callTool('edit', { path: 'count.ts' }, 'Edited count.ts');

    assert.deepEqual([written, edited].map(readEdits), [
      [{ kind: 'added', path: '/worktrees/project/new.ts', diff: '@@ -0,0 +1,1 @@\n+1\n', lines: { added: 1, removed: 0 } }],
      [{ ...COUNT_DIFF, path: '/worktrees/other/count.ts' }],
    ]);
  });

  itParam(
    'gives the sub-agent of a call: ${value.title}',
    [
      { title: 'one that the agent asked', name: 'subagent', metadata: { sessionID: 'ses_2', status: 'running' }, expected: 'ses_2' },
      { title: 'none for another tool', name: 'crm_find', metadata: { sessionID: 'ses_2' }, expected: null },
      { title: 'none when OpenCode does not name it', name: 'subagent', metadata: { status: 'running' }, expected: null },
    ],
    ({ name, metadata: given, expected }) => {
      const metadata = given as Record<string, string>;
      const follower = createConversationFollower(() => DIRECTORY);
      const call = { ...STEP, id: 'call_1' };
      const content: [{ type: 'text'; text: string }] = [{ type: 'text', text: 'It works.' }];
      follower.follow(generateConversationEvent('session.tool.input.started', { ...call, name }));

      const told = follower.follow(generateConversationEvent('session.tool.success', { ...call, content, metadata, executed: false }));
      const read = describeMessage(
        buildAssistantMessage({
          content: [{ type: 'tool', id: 'call_1', name, time: TIME, state: { status: 'completed', input: {}, content, metadata } }],
        }),
      );

      const [part] = read?.kind === 'agent-step' ? read.parts : [];
      assert.deepEqual(
        {
          told: told?.kind === 'tool-call-changed' ? told.changes.subAgentId : undefined,
          read: part?.kind === 'tool-call' ? part.subAgentId : undefined,
        },
        { told: expected, read: expected },
      );
    },
  );

  it('tells the steps of the work in place of the calls that keep them, but for a list that the tool refuses', () => {
    const follower = createConversationFollower(() => DIRECTORY);
    const call = { ...STEP, id: 'call_1' };
    const steps = [{ title: 'Add a test', status: 'active' }];
    const listChanges = (input: Record<string, unknown>) =>
      [
        generateConversationEvent('session.tool.input.started', { ...call, name: 'todo' }),
        generateConversationEvent('session.tool.called', { ...call, input, executed: false }),
        generateConversationEvent('session.tool.success', { ...call, content: [{ type: 'text', text: 'Kept.' }], executed: false }),
        generateConversationEvent('session.tool.failed', { ...call, error: LOST, executed: false }),
      ].map(follower.follow);

    const changes = [listChanges({ steps }), listChanges({ steps: 'Add a test' })];

    assert.deepEqual(changes, [
      [null, { kind: 'todo-list-changed', todoList: steps }, null, null],
      [null, null, null, null],
    ]);
  });

  it('keeps the approved implementation linked when its first step is retried', () => {
    // Queue an app-authored request behind an unrelated step.
    const request = { kind: 'implement-plan', subject: null, implementationId: 'approved-plan' } as const;
    const changes: string[] = [];
    const follower = followImplementationExecutions(PLACE.sessionID, [], (id, state) => changes.push(`${id}: ${state}`));
    follower.expectDelivery('msg_approval', request.implementationId);
    assert.equal(follower.isAwaitingDelivery(), true);
    follower.follow(
      generateConversationEvent('session.inbox.enqueued', {
        inboxID: 'msg_approval',
        item: {
          type: 'user',
          delivery: 'queue',
          payload: { text: 'Implement the approved plan.', metadata: buildMessageMetadata({ request }) },
        },
      }),
    );
    const step = {
      assistantMessageID: 'msg_implementation',
      agent: 'build',
      model: { providerID: 'anthropic', id: 'claude-sonnet-5-6' },
      started: OPENCODE_EVENT_TIME,
    };
    follower.follow(generateConversationEvent('session.step.started', { ...step, ...STEP }));
    assert.deepEqual(changes.slice(), []);

    // Deliver the request, start its step, then restart that same step.
    follower.follow(generateConversationEvent('session.inbox.delivered', { inboxID: 'msg_approval' }));
    assert.equal(follower.isAwaitingDelivery(), false);
    assert.equal(follower.isActive(), true);
    follower.follow(generateConversationEvent('session.step.started', step));
    follower.follow(generateConversationEvent('session.step.started', step));

    assert.deepEqual(changes, ['approved-plan: delivered', 'approved-plan: started']);
  });

  it('forgets the calls of the last step, as the next one can name its own the same', () => {
    const follower = createConversationFollower(() => DIRECTORY);
    const call = { ...STEP, id: 'call_1' };
    const model = { providerID: 'anthropic', id: 'claude-sonnet-5-6' };
    follower.follow(generateConversationEvent('session.tool.input.started', { ...call, name: 'write' }));
    follower.follow(
      generateConversationEvent('session.tool.called', { ...call, input: { path: 'new.ts', content: '1' }, executed: false }),
    );
    follower.follow(generateConversationEvent('session.step.started', { ...STEP, agent: 'build', model, started: OPENCODE_EVENT_TIME }));

    const ended = follower.follow(
      generateConversationEvent('session.tool.success', { ...call, content: [{ type: 'text', text: 'Read.' }], executed: false }),
    );

    assert.deepEqual(readEdits(ended), []);
  });
});

describe('describeSessionMessages', () => {
  it('gives the files that the agent changed, in the folder where it worked then', () => {
    const edit = (id: string) =>
      buildAssistantMessage({
        id,
        content: [
          {
            type: 'tool',
            id: 'call_1',
            name: 'edit',
            time: TIME,
            state: { status: 'completed', input: {}, content: [{ type: 'text', text: 'Edited.' }], metadata: EDIT_METADATA },
          },
        ],
      });
    const move = (from: string, to: string): SessionMessageInfo => ({
      id: `msg_${to}`,
      type: 'location-switched',
      time: TIME,
      location: { directory: `/worktrees/${to}` },
      previous: { location: { directory: `/worktrees/${from}` } },
    });

    const entries = describeSessionMessages(
      [edit('msg_1'), move('first', 'second'), edit('msg_2'), move('second', 'project'), edit('msg_3')],
      PLACE,
    );
    const unmoved = describeSessionMessages([edit('msg_1')], PLACE);

    assert.deepEqual(
      [entries, unmoved].map((list) => list.flatMap(listEditedPaths)),
      [['/worktrees/first/count.ts', '/worktrees/second/count.ts', '/worktrees/project/count.ts'], ['/worktrees/project/count.ts']],
    );
  });

  it('gives a message of the user', () => {
    const entry = describeMessage({ id: 'msg_1', type: 'user', text: 'Fix the count.', time: TIME });

    assert.deepEqual(entry, { kind: 'user-message', id: 'msg_1', text: 'Fix the count.', attachments: [], request: null });
  });

  it('gives what the user wrote alone, when devaim added something for the agent', () => {
    const entry = describeMessage({
      id: 'msg_1',
      type: 'user',
      text: 'Read the brief first. Fix the count.',
      metadata: buildMessageMetadata({ writtenText: 'Fix the count.' }),
      time: TIME,
    });

    assert.deepEqual(entry, { kind: 'user-message', id: 'msg_1', text: 'Fix the count.', attachments: [], request: null });
  });

  itParam(
    'gives what the user asked with a button of devaim: ${value.title}',
    [
      { title: 'a fix', request: { kind: 'fix', subject: 'Count the users' }, expected: { kind: 'fix', subject: 'Count the users' } },
      { title: 'the start', request: { kind: 'start', subject: null }, expected: { kind: 'start', subject: null } },
      { title: 'nothing for a kind of another version', request: { kind: 'dance', subject: null }, expected: null },
      { title: 'nothing for what is not one', request: 'fix', expected: null },
    ],
    ({ request, expected }) => {
      const metadata = { devaim: { request } } satisfies Record<string, object>;

      const entry = describeMessage({ id: 'msg_1', type: 'user', text: 'Implement it.', metadata, time: TIME });

      assert.deepEqual(entry, { kind: 'user-message', id: 'msg_1', text: 'Implement it.', attachments: [], request: expected });
    },
  );

  it('gives the work of a sub-agent as its agent wrote it', () => {
    const text = 'You are a subagent spawned by another session.\nCount the invitations.';

    const entry = describeMessage({ id: 'msg_1', type: 'user', text, time: TIME });

    assert.deepEqual(entry, { kind: 'user-message', id: 'msg_1', text: 'Count the invitations.', attachments: [], request: null });
  });

  it('gives what came with a message, without its content, and leaves out the files that the text names, but for the media', () => {
    const file = { data: 'ZXhwb3J0IHt9Cg==', source: { type: 'inline' as const } };

    const entry = describeMessage({
      id: 'msg_1',
      type: 'user',
      text: 'Fix @count.ts',
      files: [
        { ...file, mime: 'image/png', name: 'home.png', mention: { start: 0, end: 3, text: '@home.png' } },
        { ...file, mime: 'text/plain', name: 'count.ts', mention: { start: 4, end: 13, text: '@count.ts' } },
        { ...file, mime: 'text/plain', name: 'log.txt' },
        { ...file, mime: 'image/png', name: 'screen.png' },
        { ...file, mime: 'application/pdf' },
      ],
      time: TIME,
    });

    assert.deepEqual(entry, {
      kind: 'user-message',
      id: 'msg_1',
      text: 'Fix @count.ts',
      attachments: [
        { kind: 'image', id: 'ses_1/msg_1/0', name: 'home.png' },
        { kind: 'file', name: 'log.txt' },
        { kind: 'image', id: 'ses_1/msg_1/3', name: 'screen.png' },
        { kind: 'file', name: 'application/pdf' },
      ],
      request: null,
    });
  });

  it('gives a step with its parts in order, and the texts and the thoughts numbered as their events number them', () => {
    const entry = describeMessage(
      buildAssistantMessage({
        content: [
          { type: 'reasoning', text: 'I look.', time: { created: OPENCODE_EVENT_TIME + 1000, completed: OPENCODE_EVENT_TIME + 6000 } },
          { type: 'text', text: 'First.' },
          { type: 'tool', id: 'call_1', name: 'read', time: TIME, state: { status: 'streaming', input: '{"pa' } },
          { type: 'text', text: 'Second.' },
          { type: 'reasoning', text: 'I still look.', time: { created: OPENCODE_EVENT_TIME } },
        ],
      }),
    );

    assert.deepEqual(entry, {
      ...buildStep(),
      parts: [
        { kind: 'thought', id: 'thought-0', text: 'I look.', startedAt: SOON, endedAt: LATER },
        { kind: 'text', id: 'text-0', text: 'First.' },
        {
          kind: 'tool-call',
          id: 'call_1',
          toolName: 'read',
          status: 'being-written',
          input: {},
          output: '',
          media: [],
          edits: [],
          subAgentId: null,
        },
        { kind: 'text', id: 'text-1', text: 'Second.' },
        { kind: 'thought', id: 'thought-1', text: 'I still look.', startedAt: NOW, endedAt: null },
      ],
    });
  });

  itParam(
    'gives a tool call that is ${value.expected.status}',
    [
      { state: { status: 'running', input: { path: 'count.ts' }, metadata: {} }, expected: { status: 'running', output: '' } },
      {
        state: { status: 'completed', input: { path: 'count.ts' }, content: [{ type: 'text', text: 'Read 2 lines' }] },
        expected: { status: 'done', output: 'Read 2 lines' },
      },
      {
        state: { status: 'error', input: { path: 'count.ts' }, error: { type: 'tool.execution', message: 'No such file.' } },
        expected: { status: 'failed', output: 'No such file.' },
      },
    ] as const,
    ({ state, expected }) => {
      const message = buildAssistantMessage({
        content: [{ type: 'tool', id: 'call_1', name: 'read', time: TIME, state: structuredClone(state) as never }],
      });

      const entry = describeMessage(message);

      assert.deepEqual(entry, {
        ...buildStep(),
        parts: [
          {
            kind: 'tool-call',
            id: 'call_1',
            toolName: 'read',
            input: { path: 'count.ts' },
            media: [],
            edits: [],
            subAgentId: null,
            ...expected,
          },
        ],
      });
    },
  );

  itParam(
    'gives ${value.failure} as the failure of a step with ${value.title}',
    [
      { title: 'a lost connection', error: LOST, failure: 'The connection was lost.' },
      { title: 'a failure that has no message', error: SILENT, failure: 'provider.unknown' },
      { title: 'a stop of the user', error: STOPPED, failure: null },
    ],
    ({ error, failure }) => {
      const entry = describeMessage(buildAssistantMessage({ error }));

      assert.deepEqual(entry, { ...buildStep(), failure });
    },
  );

  itParam(
    'gives ${value.title}',
    [
      {
        title: 'a run that the user stopped',
        message: { id: 'msg_1', type: 'idle', outcome: 'interrupted', time: TIME },
        entry: { kind: 'stopped-run', id: 'msg_1' },
      },
      {
        title: 'a run that failed',
        message: { id: 'msg_1', type: 'idle', outcome: 'failed', error: LOST, time: TIME },
        entry: { kind: 'failed-run', id: 'msg_1', reason: 'The connection was lost.' },
      },
      {
        title: 'the kind of a failure that has no message',
        message: { id: 'msg_1', type: 'idle', outcome: 'failed', error: SILENT, time: TIME },
        entry: { kind: 'failed-run', id: 'msg_1', reason: 'provider.unknown' },
      },
      {
        title: 'a summary',
        message: { id: 'msg_1', type: 'compaction', status: 'completed', reason: 'auto', summary: 'A count.', time: TIME },
        entry: { kind: 'summary', id: 'msg_1' },
      },
      {
        title: 'nothing for a run that worked',
        message: { id: 'msg_1', type: 'idle', outcome: 'succeeded', time: TIME },
        entry: null,
      },
      {
        title: 'nothing for a summary that failed',
        message: { id: 'msg_1', type: 'compaction', status: 'failed', reason: 'auto', error: LOST, time: TIME },
        entry: null,
      },
      {
        title: 'nothing for a switch of agent',
        message: { id: 'msg_1', type: 'agent-switched', agent: 'plan', time: TIME },
        entry: null,
      },
    ] satisfies { title: string; message: SessionMessageInfo; entry: ConversationEntry | null }[],
    ({ message, entry }) => {
      const described = describeMessage(message);

      assert.deepEqual(described, entry);
    },
  );
});

describe('listWaitingMessages', () => {
  it('gives the messages of the user only', () => {
    const inbox: SessionInboxInfo[] = [
      { id: 'msg_1', sessionID: 'ses_1', type: 'user', payload: { text: 'Fix the count.' }, delivery: 'steer', time: TIME },
      { id: 'msg_2', sessionID: 'ses_1', type: 'synthetic', payload: { text: '<background-result>' }, delivery: 'steer', time: TIME },
    ];

    const waiting = listWaitingMessages(inbox);

    assert.deepEqual(waiting, [{ kind: 'user-message', id: 'msg_1', text: 'Fix the count.', attachments: [], request: null }]);
  });
});

function buildStep({ variant = null }: { variant?: string | null } = {}) {
  return {
    kind: 'agent-step' as const,
    id: 'msg_step',
    agentName: 'build',
    model: 'anthropic/claude-sonnet-5-6',
    variant,
    parts: [],
    failure: null,
  };
}

// A message without an effort chosen: OpenCode then keeps the variant "default".
function buildAssistantMessage(overrides: Partial<Extract<SessionMessageInfo, { type: 'assistant' }>>): SessionMessageInfo {
  return {
    id: 'msg_step',
    type: 'assistant',
    agent: 'build',
    model: { providerID: 'anthropic', id: 'claude-sonnet-5-6', variant: 'default' },
    content: [],
    cost: 0,
    tokens: TOKENS,
    time: TIME,
    ...overrides,
  };
}

function readEdits(change: ConversationChange | null) {
  return change?.kind === 'tool-call-changed' ? change.changes.edits : null;
}

function listEditedPaths(entry: ConversationEntry): string[] {
  if (entry.kind !== 'agent-step') return [];
  return entry.parts.flatMap((part) => (part.kind === 'tool-call' ? part.edits.map(({ path }) => path) : []));
}
