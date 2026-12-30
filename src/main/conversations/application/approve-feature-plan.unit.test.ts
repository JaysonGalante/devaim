import assert from 'node:assert/strict';
import { it } from 'node:test';
import { buildDevaimFilePath } from '#main/projects/domain/devaim-files.ts';
import { UserFacingError } from '#shared/errors.ts';
import { FEATURE_PLAN_FILE, featurePlanRevision } from '#shared/feature-plan.ts';
import { generateUserMessage } from '#test-support/generators/conversation.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createIdleAgent, createIdleConversation } from '#test-support/running-agent.ts';
import type { AgentMessage } from '../domain/agent-message.ts';
import { approveFeaturePlan } from './approve-feature-plan.ts';

it('keeps approval when delivery fails, and uses one request ID for simultaneous retries', async () => {
  // The agent fails to send the first request and accepts the retry.
  const plan = '# Plan\n\nImplement the two approved pull requests.\n';
  const sessionId = 'ses_feature';
  let project = generateProject({ type: 'feature', agentSessionId: sessionId });
  const sent: AgentMessage[] = [];
  const failure = new Error('Could not send');
  const agent = createIdleAgent({
    async send(message, beforeSend) {
      beforeSend?.();
      sent.push(message);
      if (sent.length === 1) throw failure;
      agent.conversation = { ...agent.conversation, isWorking: true, waitingMessages: [generateUserMessage({ request: message.request })] };
    },
  });
  const opened = createIdleConversation(agent);
  const dependencies: Parameters<typeof approveFeaturePlan>[0] = {
    projects: {
      fetch: () => project,
      update: (_id, changes) => (project = { ...project, ...changes }),
    },
    openConversations: { find: async () => opened },
    notify: () => {},
    devaimFiles: { read: (_project, file) => (file === FEATURE_PLAN_FILE ? plan : null) },
  };
  const approve = () => approveFeaturePlan(dependencies, project.id, sessionId, plan);

  // A delivery error leaves the explicit approval saved for retry.
  await assert.rejects(approve, failure);
  const { planApproval } = project;
  assert.ok(planApproval);
  assert.equal(planApproval.sessionId, sessionId);
  assert.equal(planApproval.revision, await featurePlanRevision(plan));

  // Overlapping retries must use the recorded ID and send only once.
  await Promise.all([approve(), approve()]);

  assert.equal(project.planApproval, planApproval);
  for (const { text } of sent) assert.ok(text.endsWith(`\n\n${plan}`));
  assert.deepEqual(
    sent.map(({ request }) => request),
    [
      { kind: 'implement-plan', subject: null, implementationId: planApproval.implementationId },
      { kind: 'implement-plan', subject: null, implementationId: planApproval.implementationId },
    ],
  );
});

it('sends the primary plan snapshot only after the server cancels its predecessor', async () => {
  // The earlier revision is still queued while the new plan is ready to review.
  const { agent, revise, request, project, sent, cancelled, plan } = createApproval();
  agent.cancelImplementation = async (id) => {
    cancelled.push(id);
    return false;
  };
  await request(plan);
  const first = project().planApproval!;
  const revised = '# Revised plan\n\n- Implement both PRs in order.\n';
  revise(revised);

  // If delivery beat cancellation, keep the old approval and do not enqueue the revision.
  await assert.rejects(() => request(revised), new UserFacingError('errors.agents.previousPlanRunning'));
  assert.equal(project().planApproval, first);
  assert.equal(sent.length, 1);
  assert.deepEqual(cancelled, [first.implementationId]);

  // Once the earlier request can be canceled, send only the new snapshot and canonical path.
  agent.cancelImplementation = async (id) => {
    cancelled.push(id);
    return true;
  };
  await request(revised);
  assert.deepEqual(cancelled, [first.implementationId, first.implementationId]);
  assert.equal(sent.length, 2);
  assert.ok(sent[1]?.text.endsWith(`\n\n${revised}`));
  assert.ok(!sent[1]?.text.includes('# Original plan'));
  assert.ok(sent[1]?.text.includes(JSON.stringify(buildDevaimFilePath(project(), FEATURE_PLAN_FILE))));
});

it('requires Build and includes the primary brief when approval opens a new conversation', async () => {
  // Review a saved plan in a new conversation with the read-only agent selected.
  const { agent, request, project, sent, plan } = createApproval();
  agent.conversation = { ...agent.conversation, agentId: 'plan' };
  await assert.rejects(() => request(plan), new UserFacingError('errors.agents.planNeedsBuild'));
  assert.equal(project().planApproval, undefined);
  assert.equal(sent.length, 0);

  // The server can reject a stale Build selection before it accepts the request.
  const send = agent.send;
  agent.conversation = { ...agent.conversation, agentId: 'build' };
  agent.send = async () => {
    throw new UserFacingError('errors.agents.planNeedsBuild');
  };
  await assert.rejects(() => request(plan), new UserFacingError('errors.agents.planNeedsBuild'));
  assert.equal(project().planApproval, undefined);

  // Approval from Build is the first message and must carry the project instructions.
  agent.send = send;
  await request(plan);
  assert.ok(sent[0]?.text.startsWith(`Read ${JSON.stringify(buildDevaimFilePath(project(), 'brief.md'))} first:`));
  assert.ok(sent[0]?.text.endsWith(`\n\n${plan}`));
});

it('can queue a revision behind unrelated work only once the earlier attempt finished', async () => {
  // The previous request still has work in flight when another user message is delivered.
  const { agent, request, project, revise, sent, plan } = createApproval();
  await request(plan);
  const previous = project().planApproval!;
  agent.conversation = {
    ...agent.conversation,
    entries: [...agent.conversation.waitingMessages, generateUserMessage()],
    implementations: { [previous.implementationId]: 'started' },
    waitingMessages: [],
    isWorking: true,
  };
  agent.cancelImplementation = async () => {
    throw new Error('The previous turn already finished');
  };

  const revised = '# Revised plan\n';
  revise(revised);
  await assert.rejects(() => request(revised), new UserFacingError('errors.agents.previousPlanRunning'));
  assert.equal(project().planApproval, previous);

  // The same revision can queue later, once only unrelated work remains.
  agent.conversation = { ...agent.conversation, implementations: { [previous.implementationId]: 'finished' } };
  await request(revised);
  assert.equal(sent.length, 2);
  assert.ok(sent[1]?.text.endsWith(`\n\n${revised}`));
});

it('keeps approval and sends a new attempt after the approved implementation was stopped', async () => {
  // The same plan was delivered before the user stopped its turn.
  const { agent, request, project, sent, plan } = createApproval();
  await request(plan);
  const approved = project().planApproval!;
  agent.conversation = {
    ...agent.conversation,
    entries: [...agent.conversation.waitingMessages, { kind: 'stopped-run', id: 'stopped' }],
    implementations: { [approved.implementationId]: 'interrupted' },
    waitingMessages: [],
  };

  // The retry must use a new request ID without changing the approved revision.
  await request(plan);
  assert.equal(project().planApproval?.revision, approved.revision);
  assert.notEqual(project().planApproval?.implementationId, approved.implementationId);
  assert.deepEqual(sent[1]?.request, {
    kind: 'implement-plan',
    subject: null,
    implementationId: project().planApproval?.implementationId,
  });
});

it('resumes an idle queued implementation with the same request and prompt', async () => {
  // An earlier approval is queued; its prompt includes the brief that went with the first message.
  const { agent, request, project, sent, plan } = createApproval();
  await request(plan);
  const approval = project().planApproval!;
  agent.conversation = { ...agent.conversation, isWorking: true };
  await request(plan);
  assert.equal(sent.length, 1);

  // A reopened idle inbox can resume that message without creating another attempt.
  agent.conversation = { ...agent.conversation, isWorking: false };
  await request(plan);
  assert.equal(project().planApproval, approval);
  assert.deepEqual(sent[1], sent[0]);
});

function createApproval() {
  const sessionId = 'ses_feature';
  let project = generateProject({ type: 'feature', agentSessionId: sessionId, worktreePath: '/worktrees/primary project' });
  let plan = '# Original plan\n\n- Implement the first PR.\n';
  const sent: AgentMessage[] = [];
  const cancelled: string[] = [];
  const agent = createIdleAgent({
    async send(message, beforeSend) {
      beforeSend?.();
      sent.push(message);
      agent.conversation = {
        ...agent.conversation,
        waitingMessages: [generateUserMessage({ text: message.text, request: message.request })],
      };
    },
  });
  const opened = createIdleConversation(agent);
  const dependencies: Parameters<typeof approveFeaturePlan>[0] = {
    projects: {
      fetch: () => project,
      update: (_id, changes) => (project = { ...project, ...changes }),
    },
    openConversations: { find: async () => opened },
    notify: () => {},
    devaimFiles: { read: (_project, file) => (file === FEATURE_PLAN_FILE ? plan : null) },
  };
  return {
    agent,
    plan,
    sent,
    cancelled,
    project: () => project,
    request: (reviewed: string) => approveFeaturePlan(dependencies, project.id, sessionId, reviewed),
    revise: (revision: string) => {
      plan = revision;
    },
  };
}
