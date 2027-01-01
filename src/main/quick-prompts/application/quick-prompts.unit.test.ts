import assert from 'node:assert/strict';
import { type TestContext, it } from 'node:test';
import type { AgentHandlers, RunningAgent } from '#main/conversations/application/ports.ts';
import { buildDeliveryMessageId } from '#main/conversations/domain/agent-message.ts';
import type { Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { readQuickPromptCitation } from '#shared/quick-prompt-citations.ts';
import { createTestCollection, createTestSettings } from '#test-support/fakes.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import { generateProject } from '#test-support/generators/project.ts';
import {
  generateAgentStep,
  generateAgentText,
  generateConversation,
  generatePermissionRequest,
  generateUserMessage,
  generateWorkChange,
} from '#test-support/generators/conversation.ts';
import { createIdleAgent } from '#test-support/running-agent.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { PROMPT_READ_TOOL } from '../domain/prompt-tools.ts';
import { findLinkedTickets } from './prompt-reads.ts';
import { createQuickPrompts } from './quick-prompts.ts';

it('keeps unsent drafts out of History and applies Auto mode only to the next turn', async (t) => {
  const { prompts, answer, handlers } = setUp(t);
  const draft = prompts.create(null);
  const request = generatePermissionRequest({ action: PROMPT_READ_TOOL });
  assert.deepEqual(prompts.list(), []);

  const sent = await prompts.send(draft.prompt.id, 'Where is the limit?');
  prompts.settings(draft.prompt.id, { ...draft.prompt.settings, isAutoMode: true });
  handlers().onChange({ kind: 'request-asked', request });

  assert.equal(sent?.isInHistory, true);
  assert.equal(prompts.list()[0]?.title, 'Where is the limit?');
  assert.deepEqual(prompts.read(draft.prompt.id).conversation.requests, [request]);
  assert.equal(answer.mock.callCount(), 0);

  // The next turn can allow the read automatically.
  handlers().onChange({ kind: 'request-closed', requestId: request.id });
  handlers().onChange(generateWorkChange(false));
  await prompts.send(draft.prompt.id, 'Show me the scope.');
  handlers().onChange({ kind: 'request-asked', request });

  assert.deepEqual(
    answer.mock.calls.map(({ arguments: args }) => args),
    [[request.id, { kind: 'once' }]],
  );
});

it('reports the length limit and accepts a shortened question at that limit', async (t) => {
  const { prompts, send } = setUp(t);
  const id = prompts.create(null).prompt.id;
  const question = 'a'.repeat(48_000);

  await assert.rejects(prompts.send(id, `${question}?`), {
    text: { key: 'errors.quickPrompts.messageTooLong', params: { limit: 48_000 } },
  });
  await prompts.send(id, question);

  assert.equal(send.mock.callCount(), 1);
  assert.equal(send.mock.calls[0]?.arguments[0].writtenText, question);
});

it('recognizes ticket URLs in inline code without accepting a link inside another URL', () => {
  const github = 'https://github.com/acme/demo/issues/101';
  const trello = 'https://trello.com/c/abc123';

  const tickets = findLinkedTickets(`Compare \`${github}\` and \`${trello}\`. Ignore https://example.com/?next=${github}`);

  assert.deepEqual(tickets, [github, trello]);
});

it('only reads the explicitly linked ticket when a prompt has no context', async (t) => {
  const { prompts, fetchIssue, run } = setUp(t);
  const id = prompts.create(null).prompt.id;
  await prompts.send(id, 'Check https://github.com/acme/demo/issues/101.');

  const another = await run({ kind: 'read', operation: 'ticket', value: 'https://github.com/acme/demo/issues/102' });
  const confluence = await run({ kind: 'read', operation: 'confluence', value: '18' });
  const direct = await run({ kind: 'read', operation: 'ticket', value: 'https://github.com/acme/demo/issues/101' });

  assert.match(another, /Attach a context/);
  assert.match(confluence, /Attach a context/);
  assert.match(direct, /Example ticket/);
  assert.deepEqual(
    fetchIssue.mock.calls.map(({ arguments: args }) => args),
    [['github.com/acme/demo', 101]],
  );
});

it('keeps the worktree of each cited file when two projects have the same branch', async (t) => {
  const directory = createTemporaryDirectory();
  const { prompts, projects, handlers, run, send } = setUp(t, { directory });
  const first = generateProject();
  const second = generateProject({ branch: first.branch });
  projects.insert(first);
  projects.insert(second);
  const id = prompts.create(first.id).prompt.id;
  const read = { kind: 'read', operation: 'file', value: 'src/invite.ts' } as const;
  await prompts.send(id, 'What is the limit?');

  const changed = await prompts.choose(id, { kind: 'project', projectId: second.id });
  const original = await run(read);
  handlers().onChange(generateWorkChange(false));
  await prompts.send(id, 'And in this project?');
  const next = await run(read);
  handlers().onChange(generateWorkChange(false));
  await prompts.closeAll();
  const reopened = setUp(t, { directory }).prompts;

  assert.equal(changed.activeContextLabel, `${first.branch} · ${first.worktreePath}`);
  assert.equal(citedSource(original), changed.activeContextLabel);
  assert.equal(citedSource(next), `${second.branch} · ${second.worktreePath}`);
  const sent = send.mock.calls.map(({ arguments: [message] }) => message.text);
  for (const text of [original, next, ...sent]) {
    assert.ok(!text.includes(first.worktreePath) && !text.includes(second.worktreePath));
  }

  function citedSource(page: string) {
    const address = /Cite with (\S+)#L/.exec(page)?.[1];
    assert.ok(address);
    const citation = readQuickPromptCitation(address);
    assert.ok(citation);
    return reopened.file(id, citation.id)?.source;
  }
});

it('continues a long file on the same cited copy and expires its cursor when the turn ends', async (t) => {
  const content = `${'a'.repeat(11_999)}😀${'b'.repeat(21_000)}\n${'x\n'.repeat(1_000)}last line`;
  const readFile = t.mock.fn(async () => content);
  const { prompts, repositoryId, run, handlers } = setUp(t, { readFile });
  const id = prompts.create(null).prompt.id;
  await prompts.choose(id, { kind: 'repository', repositoryId, fetch: false });
  await prompts.send(id, 'Read the whole file.');
  const first = await run({ kind: 'read', operation: 'file', value: 'sample.txt' });
  const next = (page: string) => /operation "continue" with value "([^"]+)"/.exec(page)?.[1];
  const cursor = next(first);
  assert.ok(cursor);

  const pages = [first];
  let value: string | undefined = cursor;
  while (value && pages.length < 10) {
    const page = await run({ kind: 'read', operation: 'continue', value });
    pages.push(page);
    value = next(page);
  }

  assert.equal(readFile.mock.callCount(), 1);
  assert.equal(value, undefined);
  assert.ok(pages.every((page) => page.length < 32_000 && page.includes(first.split('\n')[1]!) && page.isWellFormed()));
  const lines = pages.flatMap((page) => page.split('\n').filter((line) => /^\d+: /.test(line)));
  assert.equal(
    lines
      .filter((line) => line.startsWith('1: '))
      .map((line) => line.slice(3))
      .join(''),
    content.split('\n')[0],
  );
  assert.equal(lines.at(-1), '1002: last line');

  // The next turn cannot use a cursor from an earlier context.
  handlers().onChange(generateWorkChange(false));
  await prompts.choose(id, { kind: 'none' });
  await prompts.send(id, 'Another question.');
  assert.match(await run({ kind: 'read', operation: 'continue', value: cursor }), /unavailable/);
});

it('does not send or save a question stopped during startup', async (t) => {
  const entered = Promise.withResolvers<void>();
  const starting = Promise.withResolvers<void>();
  const { prompts, send } = setUp(t, {
    beforeStart() {
      entered.resolve();
      return starting.promise;
    },
  });
  const id = prompts.create(null).prompt.id;

  const sending = prompts.send(id, 'A draft question', 'submission-one');
  await entered.promise;
  assert.equal(prompts.read(id).hasPendingQuestion, true);
  await prompts.stop(id);
  starting.resolve();

  assert.equal(await sending, null);
  assert.equal(prompts.read(id).hasPendingQuestion, false);
  assert.equal(prompts.read(id).acceptedSubmissionId, null);
  assert.equal(send.mock.callCount(), 0);
  assert.deepEqual(prompts.list(), []);
});

it('can cancel the queued question after the send times out and OpenCode reports it is idle', async (t) => {
  const failure = new Error('OpenCode did not answer in time');
  const { prompts, handlers, send, close, cancelQueuedQuestion } = setUp(t, {
    async dispatch() {
      handlers().onChange(generateWorkChange(true));
      throw failure;
    },
  });
  const id = prompts.create(null).prompt.id;
  await assert.rejects(prompts.send(id, 'A question'), failure);
  handlers().onChange(generateWorkChange(false));
  assert.equal(prompts.read(id).hasPendingQuestion, true);
  await assert.rejects(prompts.send(id, 'Do not queue a duplicate'), { message: 'errors.quickPrompts.busy' });

  await prompts.stop(id);

  const messageId = buildDeliveryMessageId(send.mock.calls[0]?.arguments[0].deliveryId ?? '');
  assert.deepEqual(
    cancelQueuedQuestion.mock.calls.map(({ arguments: args }) => args),
    [['session', messageId]],
  );
  assert.equal(close.mock.callCount(), 1);
  assert.equal(prompts.read(id).hasPendingQuestion, false);
  assert.deepEqual(prompts.list(), []);
});

it('uses the confirmed delivery when the send response is lost', async (t) => {
  const question = 'Where is the limit?';
  const { prompts, handlers } = setUp(t, {
    async dispatch({ deliveryId }) {
      const message = generateUserMessage({ id: buildDeliveryMessageId(deliveryId ?? ''), text: question });
      handlers().onChange({ kind: 'message-sent', message });
      throw new Error('OpenCode did not answer in time');
    },
  });
  const id = prompts.create(null).prompt.id;

  const sent = await prompts.send(id, question, 'submission-one');

  assert.equal(sent?.prompt.title, question);
  assert.equal(sent?.acceptedSubmissionId, 'submission-one');
  assert.equal(sent?.isInHistory, true);
  assert.equal(prompts.list().length, 1);
});

it('keeps the transcript when the pinned commit disappears and requires a context replacement', async (t) => {
  const existing = t.mock.fn(async () => true);
  const { prompts, repositoryId, send } = setUp(t, { hasCommit: existing });
  const id = prompts.create(null).prompt.id;
  await prompts.choose(id, { kind: 'repository', repositoryId, fetch: false });
  await prompts.send(id, 'First question');
  existing.mock.mockImplementation(async () => false);
  await prompts.stop(id);

  await assert.rejects(prompts.send(id, 'Follow-up question'), { message: 'errors.quickPrompts.contextUnavailable' });

  assert.equal(prompts.read(id).isContextAvailable, false);
  assert.equal(prompts.list()[0]?.title, 'First question');
  assert.equal(send.mock.callCount(), 1);
  await prompts.choose(id, { kind: 'none' });
  assert.equal(prompts.read(id).isContextAvailable, true);
});

it('ends an interrupted answer on shutdown and when recovering an unfinished snapshot', async (t) => {
  const directory = createTemporaryDirectory();
  const { prompts, handlers } = setUp(t, { directory });
  const id = prompts.create(null).prompt.id;
  const partial = generateAgentStep({ parts: [generateAgentText({ text: 'Start by looking at' })] });
  await prompts.send(id, 'Where is the count?');
  handlers().onChange(generateWorkChange(true));
  handlers().onChange({ kind: 'entry-added', entry: partial });
  const active = prompts.read(id);
  prompts.settings(id, { ...active.prompt.settings, isAutoMode: true });

  const recovered = setUp(t, { directory }).prompts.read(id).conversation;
  await prompts.closeAll();
  const restarted = setUp(t, { directory }).prompts.read(id).conversation;

  assert.equal(active.conversation.lastRun?.endedAt, null);
  assert.equal(recovered.lastRun?.endedAt, active.prompt.updatedAt);
  for (const conversation of [recovered, restarted]) {
    assert.ok(conversation.lastRun?.endedAt);
    assert.equal(conversation.isWorking, false);
    assert.deepEqual(conversation.entries.at(-2), partial);
    assert.equal(conversation.entries.at(-1)?.kind, 'stopped-run');
    assert.equal(conversation.entries.filter(({ kind }) => kind === 'stopped-run').length, 1);
  }
});

it('saves a question as soon as the agent reads it, before the answer finishes', async (t) => {
  const directory = createTemporaryDirectory();
  const { prompts } = setUp(t, { directory });
  const id = prompts.create(null).prompt.id;
  await prompts.send(id, 'Where is the count?');

  const recovered = setUp(t, { directory }).prompts;

  assert.equal(recovered.handoff(id).transcript, 'User: Where is the count?');
  assert.deepEqual(recovered.read(id).conversation.waitingMessages, []);
});

it('keeps an interrupted answer and newer questions recovered from the agent in the handoff', async (t) => {
  const directory = createTemporaryDirectory();
  const { prompts, handlers } = setUp(t, { directory });
  const id = prompts.create(null).prompt.id;
  await prompts.send(id, 'First question');
  const first = prompts.read(id).conversation.entries[0]!;
  handlers().onChange(generateWorkChange(true));
  handlers().onChange({ kind: 'entry-added', entry: generateAgentStep({ parts: [generateAgentText({ text: 'Partial' })] }) });
  await prompts.closeAll();
  const second = generateUserMessage({ text: 'Recovered question' });
  const conversation = generateConversation({ entries: [first, second] });
  const resumed = setUp(t, { directory, conversation });

  await resumed.prompts.send(id, 'Last question');
  resumed.handlers().onChange(generateWorkChange(false));

  assert.equal(
    resumed.prompts.handoff(id).transcript,
    'User: First question\n\nAgent: Partial\n\nUser: Recovered question\n\nUser: Last question',
  );

  // A later restart can recover the same answer and a stop marker from OpenCode itself.
  const snapshot = resumed.prompts.read(id).conversation;
  const again = setUp(t, { directory, conversation: snapshot });
  await again.prompts.send(id, 'Another question');
  assert.deepEqual(again.prompts.read(id).conversation.entries.slice(0, -1), snapshot.entries);
});

it('changes the model and then the effort on the next question in the same session', async (t) => {
  const { prompts, handlers, launches, close } = setUp(t);
  const id = prompts.create(null).prompt.id;
  const initial = { model: generateModelInfo().id, variant: 'low', isAutoMode: false };
  const otherModel = { ...initial, model: generateModelInfo().id };
  const otherEffort = { ...otherModel, variant: 'high' };
  prompts.settings(id, initial);
  await prompts.send(id, 'Where is the limit?');
  handlers().onChange(generateWorkChange(true));

  prompts.settings(id, otherModel);
  assert.equal(close.mock.callCount(), 0);
  handlers().onChange(generateWorkChange(false));
  await prompts.send(id, 'What enforces it?');
  handlers().onChange(generateWorkChange(true));
  prompts.settings(id, otherEffort);
  assert.equal(close.mock.callCount(), 1);
  handlers().onChange(generateWorkChange(false));
  await prompts.send(id, 'Which tests cover it?');
  handlers().onChange(generateWorkChange(false));
  await prompts.send(id, 'Explain the last test.');

  assert.deepEqual(launches, [
    { sessionId: null, model: initial.model, variant: 'low' },
    { sessionId: 'session', model: otherModel.model, variant: 'low' },
    { sessionId: 'session', model: otherModel.model, variant: 'high' },
  ]);
});

it('retires the idle agent and resumes using the saved session', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { prompts, close, launches, handlers } = setUp(t);
  const id = prompts.create(null).prompt.id;
  await prompts.send(id, 'First question');
  handlers().onChange(generateWorkChange(false));

  t.mock.timers.tick(60_000);
  assert.equal(close.mock.callCount(), 1);
  await prompts.send(id, 'Follow-up question');

  assert.deepEqual(
    launches.map(({ sessionId }) => sessionId),
    [null, 'session'],
  );
  assert.equal(prompts.list()[0]?.title, 'First question');
});

it('restarts an idle prompt after changes to provider switches or free model availability', async (t) => {
  const { prompts, settings, launches, handlers } = setUp(t);
  const id = prompts.create(null).prompt.id;
  await prompts.send(id, 'First question');
  handlers().onChange(generateWorkChange(false));

  settings.saveDisabledProviderIds(['opencode']);
  await prompts.send(id, 'Follow-up question');
  handlers().onChange(generateWorkChange(false));
  settings.update({ areFreeModelsEnabled: !settings.fetch().areFreeModelsEnabled });
  await prompts.send(id, 'Another question');

  assert.deepEqual(
    launches.map(({ sessionId }) => sessionId),
    [null, 'session', 'session'],
  );
});

it('applies the configured agent language to the next question without changing the displayed text', async (t) => {
  const { prompts, send, handlers, settings } = setUp(t);
  const id = prompts.create(null).prompt.id;
  const question = 'Where is the limit?';
  await prompts.send(id, 'First question');
  handlers().onChange(generateWorkChange(false));
  settings.update({ agentLanguage: 'French' });

  await prompts.send(id, question);

  const message = send.mock.calls[1]?.arguments[0];
  assert.match(message?.text ?? '', /Write your messages, reports and status texts in French/);
  assert.equal(message?.writtenText, question);
});

it('retains the first accepted question until it can be saved without sending it twice', async (t) => {
  const { prompts, records, handlers, send } = setUp(t);
  const id = prompts.create(null).prompt.id;
  const insert = t.mock.method(records, 'insert', failWrite);

  const sent = await prompts.send(id, 'Where is the limit?', 'first');
  handlers().onChange(generateWorkChange(false));
  const visible = prompts.list();
  const failed = prompts.retrySave(id);
  insert.mock.restore();
  const saved = prompts.retrySave(id);

  assert.equal(sent?.acceptedSubmissionId, 'first');
  assert.equal(sent?.isInHistory, true);
  assert.deepEqual(visible, [saved.prompt]);
  assert.equal(failed.hasSaveError, true);
  assert.equal(failed.hasPendingQuestion, false);
  assert.equal(saved.hasSaveError, false);
  assert.equal(records.fetchAll().length, 1);
  assert.deepEqual(records.fetch(id).conversation, saved.conversation);
  assert.equal(send.mock.callCount(), 1);
});

it('publishes the finished answer on a write failure and retries the latest snapshot', async (t) => {
  const { prompts, handlers, records, lastView } = setUp(t);
  const id = prompts.create(null).prompt.id;
  await prompts.send(id, 'Where is the count?');
  const answer = generateAgentStep({ parts: [generateAgentText()] });
  handlers().onChange(generateWorkChange(true));
  handlers().onChange({ kind: 'entry-added', entry: answer });
  const update = t.mock.method(records, 'update', failWrite);

  handlers().onChange(generateWorkChange(false));
  const finished = lastView();
  prompts.settings(id, { ...finished.prompt.settings, isAutoMode: true });
  update.mock.restore();
  prompts.retrySave(id);

  assert.equal(finished.hasPendingQuestion, false);
  assert.equal(finished.conversation.isWorking, false);
  assert.equal(finished.hasSaveError, true);
  assert.deepEqual(finished.conversation.entries.at(-1), answer);
  assert.equal(lastView().hasSaveError, false);
  assert.equal(records.fetch(id).settings.isAutoMode, true);
  assert.deepEqual(records.fetch(id).conversation, finished.conversation);
});

it('reports an interrupted turn even when the agent ends while storage is unavailable', async (t) => {
  const { prompts, handlers, records, lastView } = setUp(t);
  const id = prompts.create(null).prompt.id;
  await prompts.send(id, 'Where is the count?');
  handlers().onChange(generateWorkChange(true));
  handlers().onChange({ kind: 'entry-added', entry: generateAgentStep({ parts: [generateAgentText()] }) });
  const update = t.mock.method(records, 'update', failWrite);

  handlers().onEnd();
  const ended = lastView();
  update.mock.restore();
  await prompts.closeAll();

  assert.equal(ended.hasSaveError, true);
  assert.equal(ended.hasPendingQuestion, false);
  assert.equal(ended.conversation.isWorking, false);
  assert.equal(ended.conversation.entries.at(-1)?.kind, 'stopped-run');
  assert.deepEqual(records.fetch(id).conversation, ended.conversation);
});

it('clears a permission when agent deletion fails and resumes the same prompt', async (t) => {
  const failure = new Error('Deletion failed');
  const { prompts, handlers, records, launches, lastView } = setUp(t, {
    async removeSession() {
      throw failure;
    },
  });
  const id = prompts.create(null).prompt.id;
  await prompts.send(id, 'What is the limit?');
  handlers().onChange(generateWorkChange(true));
  handlers().onChange({ kind: 'request-asked', request: generatePermissionRequest({ action: PROMPT_READ_TOOL }) });

  await assert.rejects(prompts.remove(id), failure);
  const remaining = lastView();
  const stored = records.fetch(id);
  await prompts.send(id, 'Continue.');

  assert.deepEqual(remaining.conversation.requests, []);
  assert.equal(remaining.conversation.isWorking, false);
  assert.equal(remaining.hasPendingQuestion, false);
  assert.equal(remaining.isDeletionPending, false);
  assert.equal(stored.deletionPending, false);
  assert.deepEqual(stored.conversation, remaining.conversation);
  assert.equal(launches[1]?.sessionId, 'session');
});

it('keeps the session when the local deletion checkpoint cannot be saved', async (t) => {
  const removeSession = t.mock.fn(async () => {});
  const { prompts, records, lastView } = setUp(t, { removeSession });
  const id = prompts.create(null).prompt.id;
  await prompts.send(id, 'Where is the limit?');
  const update = t.mock.method(records, 'update', failWrite);

  await assert.rejects(prompts.remove(id), /Write failed/);
  const remaining = lastView();
  update.mock.restore();
  prompts.retrySave(id);

  assert.equal(removeSession.mock.callCount(), 0);
  assert.equal(remaining.hasSaveError, true);
  assert.equal(remaining.isDeletionPending, false);
  assert.equal(remaining.hasPendingQuestion, false);
  assert.equal(records.fetch(id).sessionId, 'session');
});

it('keeps a failed local deletion retryable across restart without resuming the deleted session', async (t) => {
  const directory = createTemporaryDirectory();
  const removeSession = t.mock.fn(async () => {
    assert.equal(records.fetch(id).deletionPending, true);
  });
  const { prompts, handlers, records, lastView } = setUp(t, { directory, removeSession });
  const id = prompts.create(null).prompt.id;
  await prompts.send(id, 'Where is the limit?');
  handlers().onChange(generateWorkChange(true));
  handlers().onChange({ kind: 'entry-added', entry: generateAgentStep({ parts: [generateAgentText({ text: 'Start here.' })] }) });
  handlers().onChange({ kind: 'request-asked', request: generatePermissionRequest({ action: PROMPT_READ_TOOL }) });
  t.mock.method(records, 'remove', failWrite);

  await assert.rejects(prompts.remove(id), /Write failed/);
  const remaining = lastView();
  const reopened = setUp(t, {
    directory,
    async removeSession() {
      throw new UserFacingError('errors.agents.conversationGone');
    },
  });

  assert.equal(remaining.isDeletionPending, true);
  assert.equal(remaining.hasPendingQuestion, false);
  assert.equal(removeSession.mock.callCount(), 1);
  assert.deepEqual(remaining.conversation.requests, []);
  assert.equal(reopened.prompts.read(id).isDeletionPending, true);
  assert.equal(reopened.prompts.handoff(id).transcript, 'User: Where is the limit?\n\nAgent: Start here.');
  await assert.rejects(reopened.prompts.send(id, 'Follow-up'), { message: 'errors.quickPrompts.deletionPending' });
  assert.deepEqual(reopened.launches, []);
  assert.equal(await reopened.prompts.remove(id), true);
  assert.deepEqual(reopened.prompts.list(), []);
});

function failWrite(): never {
  throw new Error('Write failed');
}

it('removes a saved prompt when its OpenCode session is already gone', async (t) => {
  const { prompts } = setUp(t, {
    async removeSession() {
      throw new UserFacingError('errors.agents.conversationGone');
    },
  });
  const id = prompts.create(null).prompt.id;
  await prompts.send(id, 'Where is the count?');

  assert.equal(await prompts.remove(id), true);
  assert.deepEqual(prompts.list(), []);
});

function setUp(
  t: TestContext,
  {
    directory = createTemporaryDirectory(),
    conversation = generateConversation(),
    beforeStart,
    dispatch,
    hasCommit,
    readFile,
    removeSession,
  }: {
    directory?: string;
    conversation?: RunningAgent['conversation'];
    beforeStart?: () => Promise<void>;
    dispatch?: RunningAgent['send'];
    hasCommit?: () => Promise<boolean>;
    readFile?: () => Promise<string>;
    removeSession?: () => Promise<void>;
  } = {},
) {
  const settings = createTestSettings(directory);
  const projects = createTestCollection<Project>(directory, 'projects');
  type Dependencies = Parameters<typeof createQuickPrompts>[0];
  const records: Dependencies['records'] = createTestCollection(directory, 'quick-prompts');
  const changed = t.mock.fn<Dependencies['changed']>();
  const answer = t.mock.fn(createIdleAgent().answerPermission);
  const send = t.mock.fn<RunningAgent['send']>(async (message, beforeSend) => {
    beforeSend?.();
    if (dispatch) return dispatch(message);
    const user = generateUserMessage({ id: buildDeliveryMessageId(message.deliveryId ?? ''), text: message.writtenText });
    activeHandlers?.onChange({ kind: 'message-sent', message: user });
    activeHandlers?.onChange({ kind: 'message-read', messageId: user.id });
  });
  const stop = t.mock.fn(async () => activeHandlers?.onChange(generateWorkChange(false)));
  const close = t.mock.fn(createIdleAgent().close);
  const cancelQueuedQuestion = t.mock.fn(async (_sessionId: string, _messageId: string) => {
    assert.ok(close.mock.callCount() > 0, 'Close the dispatcher before clearing its inbox');
  });
  const launches: { sessionId: string | null; model: string | null; variant: string | null }[] = [];
  const fetchIssue = t.mock.fn(async (_repo: string, number: number) => generateIssue({ number, title: 'Example ticket' }));
  let activeHandlers: AgentHandlers | undefined;
  let runTool: Parameters<Parameters<typeof createQuickPrompts>[0]['runner']['start']>[0]['runTool'] | undefined;
  const prompts = createQuickPrompts({
    settings,
    projects,
    records,
    system: { fileExists: () => true },
    files: {
      resolveBase: async () => 'a'.repeat(40),
      hasCommit: hasCommit ?? (async () => true),
      list: async () => [],
      search: async () => [],
      read: readFile ?? (async () => ''),
      readTicketCopy: async () => null,
      history: async () => '',
    },
    github: { fetchIssue },
    trello: { fetchCard: async () => generateIssue() },
    confluence: () => ({ fetchPage: async () => ({ id: '18', url: '', title: '', version: 1, storageBody: '' }) }),
    confirmation: { confirm: async () => true },
    changed,
    runner: {
      async start(launch, listeners) {
        await beforeStart?.();
        const {
          sessionId,
          settings: { model, variant },
        } = launch;
        launches.push({ sessionId, model, variant });
        activeHandlers = listeners;
        runTool = launch.runTool;
        return { sessionId: 'session', agent: createIdleAgent({ conversation, answerPermission: answer, send, stop, close }) };
      },
      removeSession: removeSession ?? (async () => {}),
      cancelQueuedQuestion,
      listModels: async () => generateModelList(),
      close: async () => {},
    },
  });
  t.after(() => prompts.closeAll());
  return {
    prompts,
    projects,
    records,
    lastView: () => changed.mock.calls.at(-1)!.arguments[1]!,
    settings,
    repositoryId: settings.fetch().defaultRepositoryId,
    fetchIssue,
    answer,
    send,
    close,
    cancelQueuedQuestion,
    launches,
    handlers: () => activeHandlers!,
    run: (call: Parameters<NonNullable<typeof runTool>>[0]) => runTool!(call),
  };
}
