import assert from 'node:assert/strict';
import path from 'node:path';
import { it } from 'node:test';
import { createTestCollection } from '#test-support/fakes.ts';
import { generateConversation, generateUserMessage } from '#test-support/generators/conversation.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createIdleAgent, createIdleConversation } from '#test-support/running-agent.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { buildDeliveryMessageId } from '../domain/agent-message.ts';
import { deliverQuickPrompts, forgetCancelledQuickPrompt, queueQuickPrompt } from './receive-quick-prompt.ts';

it('keeps a failed handoff queued and shares its retry without sending it twice', async (t) => {
  const project = generateProject({ agentSessionId: 'session-one' });
  const projects = createTestCollection<typeof project>(createTemporaryDirectory(), 'projects');
  projects.insert(project);
  const dependencies = { projects, notify: t.mock.fn() };
  const handoff = { id: 'preview-1', title: 'The count', transcript: 'User: Where is the count?\n\nAgent: In the report.' };
  const send = t.mock.fn(createIdleAgent().send);
  send.mock.mockImplementationOnce(async () => {
    throw new Error('Agent stopped');
  });
  const opened = createIdleConversation(createIdleAgent({ send }));
  queueQuickPrompt(projects, project.id, handoff);
  const deliveryId = projects.fetch(project.id).quickPromptHandoffs?.[0]?.deliveryId;
  assert.ok(deliveryId);

  await assert.rejects(deliverQuickPrompts(dependencies, project.id, opened), /Agent stopped/);
  assert.deepEqual(projects.fetch(project.id).quickPromptHandoffs, [{ ...handoff, deliveryId, failed: true }]);
  await Promise.all([deliverQuickPrompts(dependencies, project.id, opened), deliverQuickPrompts(dependencies, project.id, opened)]);
  assert.equal(send.mock.callCount(), 1);

  // Two opens racing the explicit retry share a single attempt.
  const retryId = queueQuickPrompt(projects, project.id, handoff);
  await Promise.all([
    deliverQuickPrompts(dependencies, project.id, opened, retryId),
    deliverQuickPrompts(dependencies, project.id, opened),
  ]);

  assert.deepEqual(
    send.mock.calls.map(({ arguments: [message] }) => [message.deliveryId, message.writtenText]),
    [
      [deliveryId, handoff.transcript],
      [deliveryId, handoff.transcript],
    ],
  );
  const instructions = send.mock.calls[0]?.arguments[0].text ?? '';
  assert.ok(instructions.includes(JSON.stringify(path.join(project.worktreePath, '.devaim', 'brief.md'))));
  assert.match(instructions, /wait for the user to explicitly request a change/);
  assert.deepEqual(projects.fetch(project.id).quickPromptHandoffs, [
    { ...handoff, deliveryId, transcript: null, deliveredSessionId: project.agentSessionId },
  ]);
  assert.equal(dependencies.notify.mock.callCount(), 2);
});

it('delivers later shares from setup in the same session even when the first is rejected', async (t) => {
  const project = generateProject({ status: 'setup-failed', agentSessionId: 'original' });
  const projects = createTestCollection<typeof project>(createTemporaryDirectory(), 'projects');
  projects.insert(project);
  const dependencies = { projects, notify: t.mock.fn() };
  const first = { id: 'one', title: 'The total', transcript: 'User: What is the total?' };
  const second = { id: 'two', title: 'The count', transcript: 'User: Where is the count?' };
  const send = t.mock.fn(createIdleAgent().send);
  send.mock.mockImplementationOnce(async () => {
    throw new Error('Rejected the total');
  });
  const opened = createIdleConversation(createIdleAgent({ send }));
  queueQuickPrompt(projects, project.id, first);
  queueQuickPrompt(projects, project.id, second);
  await deliverQuickPrompts(dependencies, project.id, opened);
  assert.equal(send.mock.callCount(), 0);

  projects.update(project.id, { status: 'ready' });
  await assert.rejects(deliverQuickPrompts(dependencies, project.id, opened), /Rejected the total/);
  const deliveries = projects.fetch(project.id).quickPromptHandoffs;

  assert.deepEqual(
    send.mock.calls.map(({ arguments: [message] }) => message.writtenText),
    [first.transcript, second.transcript],
  );
  assert.equal(deliveries?.[0]?.failed, true);
  assert.equal(deliveries?.[1]?.deliveredSessionId, project.agentSessionId);
  assert.equal(deliveries?.[1]?.transcript, null);
});

it('resumes only the selected handoff when several are unread in the same conversation', async (t) => {
  const sessionId = 'session-one';
  const selected = { id: 'second', title: 'The count', transcript: 'User: Check the second count.' };
  const deliveries = ['first', selected.id, 'third'].map((id) => ({
    id,
    title: selected.title,
    deliveryId: `delivery-${id}`,
    deliveredSessionId: sessionId,
    transcript: null,
  }));
  const project = generateProject({ agentSessionId: sessionId, quickPromptHandoffs: deliveries });
  const projects = createTestCollection<typeof project>(createTemporaryDirectory(), 'projects');
  projects.insert(project);
  const dependencies = { projects, notify: t.mock.fn() };
  const waitingMessages = deliveries.map(({ id, deliveryId, title }) =>
    generateUserMessage({
      id: buildDeliveryMessageId(deliveryId),
      text: `User: Check the ${id} count.`,
      request: { kind: 'quick-prompt', subject: title },
    }),
  );
  const send = t.mock.fn(createIdleAgent().send);
  const opened = createIdleConversation(createIdleAgent({ send, conversation: generateConversation({ waitingMessages }) }));

  const retryId = queueQuickPrompt(projects, project.id, selected);
  await deliverQuickPrompts(dependencies, project.id, opened, retryId);

  assert.equal(send.mock.callCount(), 1);
  const message = send.mock.calls[0]?.arguments[0];
  assert.equal(message?.deliveryId, 'delivery-second');
  assert.equal(message?.writtenText, selected.transcript);
});

it('queues a shared preview for a new conversation without replacing a pending delivery', () => {
  const preview = { id: 'preview-1', title: 'The count', transcript: 'User: Where is the count?' };
  const delivered = { ...preview, deliveryId: 'first', transcript: null, deliveredSessionId: 'session-one' };
  const project = generateProject({ agentSessionId: 'session-two', quickPromptHandoffs: [delivered] });
  const projects = createTestCollection<typeof project>(createTemporaryDirectory(), 'projects');
  projects.insert(project);

  queueQuickPrompt(projects, project.id, preview);
  const deliveryId = projects.fetch(project.id).quickPromptHandoffs?.[0]?.deliveryId;
  queueQuickPrompt(projects, project.id, preview);

  assert.ok(deliveryId && deliveryId !== delivered.deliveryId);
  assert.deepEqual(projects.fetch(project.id).quickPromptHandoffs, [{ ...preview, deliveryId }]);
});

it('can send the same preview again after the receiving agent confirms cancellation', (t) => {
  const project = generateProject();
  const projects = createTestCollection<typeof project>(createTemporaryDirectory(), 'projects');
  projects.insert(project);
  const dependencies = { projects, notify: t.mock.fn() };
  const preview = { id: 'preview-1', title: 'The count', transcript: 'User: Where is the count?' };
  queueQuickPrompt(projects, project.id, preview);
  const firstDelivery = projects.fetch(project.id).quickPromptHandoffs?.[0]?.deliveryId;
  assert.ok(firstDelivery);

  forgetCancelledQuickPrompt(dependencies, project.id, buildDeliveryMessageId(firstDelivery));
  queueQuickPrompt(projects, project.id, preview);

  const [resend] = projects.fetch(project.id).quickPromptHandoffs ?? [];
  assert.equal(resend?.transcript, preview.transcript);
  assert.ok(resend?.deliveryId && resend.deliveryId !== firstDelivery);
});
