import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { buildDevaimFilePath } from '#main/projects/domain/devaim-files.ts';
import { findImplementationRequest } from '#shared/conversation-changes.ts';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { OPUS, setUpConversations, summarizeEntries } from '#test-support/conversations.ts';
import { generateMessageDraft } from '#test-support/generators/conversation.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { waitUntil } from '#test-support/wait-until.ts';
import { RESTING_ACTIVITY } from '../domain/conversation-activity.ts';
import { sendMessage, startOnBrief } from './act-on-conversation.ts';
import {
  type ConversationDependencies,
  openConversation,
  restartAgent,
  sendQuickPromptHandoffs,
  startNewConversation,
} from './open-conversation.ts';
import type { AgentHandlers } from './ports.ts';

const BRIEF_PROMPT = 'Read .devaim/brief.md and follow it.';
const TEST_OPTIONS = { timeout: 30_000 };
// More than devaim waits before it tells that an agent rests.
const LATE_CHANGE_MS = 400;

describe('openConversation', () => {
  it('leaves a new share with the sender when startup fails, without dropping an earlier pending handoff', TEST_OPTIONS, async () => {
    const previous = { id: 'previous', title: 'The total', transcript: 'User: What is the total?', deliveryId: 'original' };
    const { dependencies, project, listener } = setUpConversations({
      type: 'free',
      model: 'anthropic/claude-gone',
      quickPromptHandoffs: [previous],
    });
    const handoff = { id: 'new', title: 'The count', transcript: 'User: Where is the count?' };

    await assert.rejects(sendQuickPromptHandoffs(dependencies, project.id, handoff), { message: 'errors.agents.modelUnavailable' });
    assert.deepEqual(dependencies.projects.fetch(project.id).quickPromptHandoffs, [previous]);

    // Fixing the model resumes only the handoff the project had already accepted.
    dependencies.projects.update(project.id, { model: OPUS.id });
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();

    assert.deepEqual(summarizeEntries(listener.conversation()), [previous.transcript, 'Done.']);
    assert.deepEqual(
      dependencies.projects.fetch(project.id).quickPromptHandoffs?.map(({ deliveryId }) => deliveryId),
      ['original'],
    );
  });

  it('keeps a rejected delivery out of later shares, even when the project reopens', TEST_OPTIONS, async () => {
    const { dependencies, project, refuseMessages, acceptMessages, listener } = setUpConversations({ type: 'free' });
    const first = { id: 'first', title: 'The total', transcript: 'User: What is the total?' };
    const second = { id: 'second', title: 'The count', transcript: 'User: Where is the count?' };
    refuseMessages();
    await assert.rejects(sendQuickPromptHandoffs(dependencies, project.id, first), /refused the message/);
    const failed = dependencies.projects.fetch(project.id).quickPromptHandoffs?.[0];
    assert.ok(failed?.failed && failed.deliveryId);
    await dependencies.openConversations.close([project.id]);

    acceptMessages();
    await openConversation(dependencies, project.id);
    await sendQuickPromptHandoffs(dependencies, project.id, second);
    await listener.waitForAnswer();

    assert.deepEqual(summarizeEntries(listener.conversation()), [second.transcript, 'Done.']);
    assert.deepEqual(dependencies.projects.fetch(project.id).quickPromptHandoffs?.[0], failed);

    // Sharing the original preview again retries just that delivery.
    await sendQuickPromptHandoffs(dependencies, project.id, first);
    const sent = dependencies.projects.fetch(project.id).quickPromptHandoffs?.find(({ id }) => id === first.id);

    assert.equal(sent?.deliveryId, failed.deliveryId);
    assert.equal(sent?.transcript, null);
    assert.equal(sent?.failed, undefined);
  });

  it('leaves a new share with its sender if an earlier queued handoff fails on first delivery', TEST_OPTIONS, async () => {
    const first = { id: 'first', title: 'The total', transcript: 'User: What is the total?', deliveryId: 'original' };
    const { dependencies, project, refuseMessages } = setUpConversations({ type: 'free', quickPromptHandoffs: [first] });
    const second = { id: 'second', title: 'The count', transcript: 'User: Where is the count?' };
    refuseMessages();

    await assert.rejects(sendQuickPromptHandoffs(dependencies, project.id, second), /refused the message/);

    assert.deepEqual(dependencies.projects.fetch(project.id).quickPromptHandoffs, [{ ...first, failed: true }]);
  });

  it('does not queue a share for an agent closed during startup', TEST_OPTIONS, async () => {
    const { dependencies, project, runDuring } = setUpConversations({ type: 'free' });
    const handoff = { id: 'share', title: 'The count', transcript: 'User: Where is the count?' };
    let closing: Promise<void> | undefined;
    runDuring('createSession', () => {
      closing = dependencies.openConversations.close([project.id]);
    });

    await assert.rejects(sendQuickPromptHandoffs(dependencies, project.id, handoff), new UserFacingError('errors.agents.agentEnded'));
    await closing;

    assert.deepEqual(dependencies.projects.fetch(project.id).quickPromptHandoffs ?? [], []);
  });

  it('delivers an explicit share when the project opens at the same time', TEST_OPTIONS, async () => {
    const { dependencies, project, listener } = setUpConversations({
      type: 'free',
      lastTurn: { endedAt: new Date().toISOString(), outcome: 'succeeded' },
    });
    const handoff = { id: 'share', title: 'The count', transcript: 'User: Where is the count?' };

    await Promise.all([openConversation(dependencies, project.id), sendQuickPromptHandoffs(dependencies, project.id, handoff)]);

    assert.equal(dependencies.projects.fetch(project.id).quickPromptHandoffs?.[0]?.transcript, null);
    await listener.waitForAnswer();
    assert.deepEqual(summarizeEntries(listener.conversation()), [handoff.transcript, 'Done.']);
  });

  it('opens the project while a handoff is pending and leaves a rejected handoff ready to retry', TEST_OPTIONS, async () => {
    const { dependencies, project, listener } = setUpConversations();
    const start = dependencies.harness.start;
    const delivery = Promise.withResolvers<void>();
    dependencies.harness.start = async (launch, handlers) => {
      const agent = await start(launch, handlers);
      return { ...agent, send: (message) => (message.deliveryId ? delivery.promise : agent.send(message)) };
    };
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    const handoff = { id: 'preview-1', title: 'The count', transcript: 'User: Where is the count?' };
    dependencies.projects.update(project.id, { quickPromptHandoffs: [handoff] });

    const opened = await openConversation(dependencies, project.id);
    delivery.reject(new Error('Delivery refused'));
    await waitUntil(
      'the failed handoff is kept for retry',
      () => dependencies.projects.fetch(project.id).quickPromptHandoffs?.[0]?.failed === true,
    );

    assert.deepEqual(summarizeEntries(opened.conversation), [BRIEF_PROMPT, 'Done.']);
    assert.deepEqual(dependencies.projects.fetch(project.id).quickPromptHandoffs, [{ ...handoff, failed: true }]);
  });

  it('starts the agent of a new project on its worktree and its model, and gives it the brief', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, updates, listener } = setUpConversations({ model: OPUS.id, variant: 'high' });

    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();

    const { agentSessionId } = dependencies.projects.fetch(project.id);
    const session = await readSession(dependencies, agentSessionId);
    const [launch] = launches;
    const config = JSON.parse(launch?.configContent ?? '{}') as { model: string; policies: unknown[]; plugins?: string[] };
    assert.deepEqual(summarizeEntries(listener.conversation()), [BRIEF_PROMPT, 'Done.']);
    assert.deepEqual(
      { launchCount: launches.length, directory: launch?.directory, isSessionSaved: launch?.sessionId === agentSessionId },
      { launchCount: 1, directory: project.worktreePath, isSessionSaved: true },
    );
    assert.deepEqual(
      { session, configModel: config.model, isLocked: config.policies.length === 2, plugins: config.plugins },
      {
        session: { providerID: 'anthropic', id: 'claude-opus-5-5', variant: 'high' },
        configModel: 'anthropic/claude-opus-5-5#high',
        isLocked: true,
        plugins: ['file:///plugins/devaim-todo'],
      },
    );
    assert.deepEqual(updates, [agentSessionId]);
  });

  it(
    'drops the steps that the last agent left once the user turned them off, and has them again once they are on',
    TEST_OPTIONS,
    async () => {
      const { dependencies, project, listener } = setUpConversations();
      await openConversation(dependencies, project.id);
      await listener.waitForAnswer();
      const { agent } = await dependencies.openConversations.find(project.id)!;
      await agent.send({ text: 'Plan the work.' });
      await waitUntil('the agent gives its steps', () => listener.conversation().todoList.length > 0 && !listener.conversation().isWorking);
      const reopenWith = async (areAgentStepsShown: boolean) => {
        dependencies.settings.update({ areAgentStepsShown });
        return (await restartAgent(dependencies, project.id)).conversation.todoList.length;
      };

      const counts = [await reopenWith(false), await reopenWith(true)];

      assert.deepEqual(counts, [0, 3]);
    },
  );

  it('gives what was said before to an agent that starts again, and sends it nothing', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, listener } = setUpConversations();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    await dependencies.openConversations.close([project.id]);
    const changeCount = listener.changeNumbers.length;

    const second = await openConversation(dependencies, project.id);

    assert.deepEqual(summarizeEntries(second.conversation), [BRIEF_PROMPT, 'Done.']);
    assert.deepEqual(
      {
        launchCount: launches.length,
        isSameSession: launches[0]?.sessionId === launches[1]?.sessionId,
        changeCount: listener.changeNumbers.length,
      },
      { launchCount: 2, isSameSession: true, changeCount },
    );
  });

  it('gives existing feature sessions the current approval instructions with a read-only brief directory', TEST_OPTIONS, async () => {
    // The feature and its edited brief predate the workflow in the Agent tab.
    const { dependencies, project, launches, listener, featureInstructionsDirectory } = setUpConversations({ type: 'feature' });
    const brief = '# My brief\n\nPropose a plan in chat and wait for permission.\n';
    const briefPath = buildDevaimFilePath(project, 'brief.md');
    fs.mkdirSync(path.dirname(briefPath));
    fs.writeFileSync(briefPath, brief);
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    // Reopening the session reads the new instructions from app data and changes neither the brief nor its worktree.
    fs.chmodSync(path.dirname(briefPath), 0o555);
    try {
      await restartAgent(dependencies, project.id);
    } finally {
      fs.chmodSync(path.dirname(briefPath), 0o755);
    }
    const planPath = buildDevaimFilePath(project, 'plan.md');
    const instructionsPath = path.join(featureInstructionsDirectory, `${encodeURIComponent(project.id)}.md`);
    const config = JSON.parse(launches[1]!.configContent) as { instructions: string[] };
    assert.equal(launches[1]?.sessionId, launches[0]?.sessionId);
    assert.ok(config.instructions.includes(instructionsPath));
    const instructions = fs.readFileSync(instructionsPath, 'utf8');
    assert.ok(instructions.includes(JSON.stringify(planPath)));
    assert.match(instructions, /Wait for the \*\*Approve and implement\*\* request/);
    assert.equal(fs.readFileSync(briefPath, 'utf8'), brief);
    assert.deepEqual(fs.readdirSync(path.dirname(briefPath)), ['brief.md']);
  });

  it('recovers a lost implementation without assigning it the outcome of a later turn', TEST_OPTIONS, async () => {
    // End the server while the approved request is asking for permission.
    const { dependencies, project, listener } = setUpConversations();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    const sessionId = dependencies.projects.fetch(project.id).agentSessionId!;
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    const approval = { sessionId, implementationId, revision: 'reviewed' };
    dependencies.projects.update(project.id, { type: 'feature', planApproval: approval });
    const { agent } = await dependencies.openConversations.find(project.id)!;
    await agent.send({
      text: 'Ask for a permission.',
      request: { kind: 'implement-plan', subject: null, implementationId },
    });
    await waitUntil('the implementation asks', () => listener.conversation().requests.length > 0);
    const reopened = await restartAgent(dependencies, project.id);
    assert.equal(findImplementationRequest(reopened.conversation, implementationId), 'interrupted');

    // An ordinary successful turn after the restart cannot finish the earlier implementation.
    await sendMessage(dependencies, project.id, generateMessageDraft({ text: 'Say hello.' }));
    await waitUntil('the new turn answers', () => listener.conversation().entries.length > 3 && !listener.conversation().isWorking);
    const again = await restartAgent(dependencies, project.id);
    assert.equal(findImplementationRequest(again.conversation, implementationId), 'interrupted');
    assert.deepEqual(dependencies.projects.fetch(project.id).planApproval, { ...approval, outcome: 'interrupted' });
  });

  it('keeps owned inbox results across a restart until the new agent takes them back', TEST_OPTIONS, async () => {
    // The running agent reports a queued result from approved work.
    const { dependencies, project, launches, listener } = setUpConversations();
    const start = dependencies.harness.start;
    let report: AgentHandlers['onPlanResult'];
    dependencies.harness.start = (launch, handlers) => {
      report = handlers.onPlanResult;
      return start(launch, handlers);
    };
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    const result = { sessionId: dependencies.projects.fetch(project.id).agentSessionId!, inboxId: 'msg_approved_result' };
    report!(result, true);
    assert.deepEqual(dependencies.projects.fetch(project.id).queuedPlanResults, [result]);

    // The replacement knows which result is from ended work, and confirms that it is no longer queued.
    await restartAgent(dependencies, project.id);
    assert.deepEqual(launches[1]?.queuedPlanResults, [result]);
    assert.equal(dependencies.projects.fetch(project.id).queuedPlanResults, undefined);
  });

  it('waits for Stop to finish even after the agent reports idle during a requested restart', TEST_OPTIONS, async () => {
    // A settings change asks for a restart while the agent is busy.
    const { dependencies, project, launches, listener } = setUpConversations();
    const restReached = Promise.withResolvers<void>();
    const finishStop = Promise.withResolvers<void>();
    const start = dependencies.harness.start;
    dependencies.harness.start = async (launch, handlers) => {
      const agent = await start(launch, handlers);
      return {
        ...agent,
        async stop() {
          await agent.stop();
          restReached.resolve();
          await finishStop.promise;
        },
      };
    };
    const opened = await openAgent(dependencies, project.id);
    await opened.agent.send({ text: 'Take your time.' });
    await waitUntil('the agent works', () => listener.conversation().isWorking);
    opened.restartOnceIdle();

    // Reaching idle does not let the restart close the server during Stop cleanup.
    const stopping = opened.stop();
    try {
      await restReached.promise;
      assert.equal(listener.conversation().isWorking, false);
      assert.equal(await dependencies.openConversations.find(project.id), opened);
    } finally {
      finishStop.resolve();
      await stopping;
    }
    await openConversation(dependencies, project.id);
    assert.equal(launches.length, 2);
  });

  it('tells the window that the steps are gone when an agent starts again by itself, and takes no other ones', TEST_OPTIONS, async () => {
    const { dependencies, project, listener } = setUpConversations();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    const { agent, restartOnceIdle } = await dependencies.openConversations.find(project.id)!;
    await agent.send({ text: 'Plan the work.' });
    await waitUntil('the agent gives its steps', () => listener.conversation().todoList.length > 0 && !listener.conversation().isWorking);
    dependencies.settings.update({ areAgentStepsShown: false });

    restartOnceIdle();
    const next = await dependencies.openConversations.find(project.id)!;
    const onceStarted = listener.conversation().todoList.length;
    await next.agent.send({ text: 'Plan the work.' });
    await waitUntil('the agent answers again', () => listener.conversation().entries.length === 6 && !listener.conversation().isWorking);

    assert.deepEqual({ onceStarted, later: listener.conversation().todoList.length }, { onceStarted: 0, later: 0 });
  });

  it('gives the conversation as it is now while the agent runs, without another agent', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, listener } = setUpConversations();
    await Promise.all([openConversation(dependencies, project.id), openConversation(dependencies, project.id)]);
    await listener.waitForAnswer();

    const later = await openConversation(dependencies, project.id);

    assert.deepEqual(
      { later: summarizeEntries(later.conversation), launchCount: launches.length },
      { later: [BRIEF_PROMPT, 'Done.'], launchCount: 1 },
    );
  });

  it('forgets the session of an agent that could not start, so that the next one gets the brief', TEST_OPTIONS, async () => {
    const { dependencies, project, variables, updates, deletedSessions, listener } = setUpConversations();
    variables.DEVAIM_FAKE_OPENCODE_FAILING_ROUTE = 'GET /api/event';

    await assert.rejects(() => openConversation(dependencies, project.id));
    const saved = dependencies.projects.fetch(project.id).agentSessionId;
    delete variables.DEVAIM_FAKE_OPENCODE_FAILING_ROUTE;
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();

    const [firstSession, , secondSession] = updates;
    assert.deepEqual(
      { saved, updates, deletedSessions, conversation: summarizeEntries(listener.conversation()) },
      { saved: null, updates: [firstSession, null, secondSession], deletedSessions: [firstSession], conversation: [BRIEF_PROMPT, 'Done.'] },
    );
    assert.notEqual(secondSession, firstSession);
  });

  it('leaves no agent running that did not get the brief', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, countRunning, refuseMessages } = setUpConversations();
    refuseMessages();

    const act = () => openConversation(dependencies, project.id);

    await assert.rejects(act, { message: 'The agent refused the message.' });
    assert.deepEqual(
      { launchCount: launches.length, running: countRunning(), agentSessionId: dependencies.projects.fetch(project.id).agentSessionId },
      { launchCount: 1, running: 0, agentSessionId: null },
    );
  });

  itParam(
    'starts no agent in the folder that a project left while devaim prepared ${value.title}',
    [
      { title: 'its first agent', hasSession: false },
      { title: 'its next agent', hasSession: true },
    ],
    async ({ hasSession }) => {
      const { dependencies, project, launches, deletedSessions, runDuring } = setUpConversations();
      const sessionId = hasSession ? await dependencies.opencode.createSession(project.worktreePath, null) : null;
      dependencies.projects.update(project.id, { agentSessionId: sessionId });
      runDuring(hasSession ? 'updateSessionModel' : 'createSession', () => {
        dependencies.projects.update(project.id, { worktreePath: createTemporaryDirectory() });
      });

      const act = () => openConversation(dependencies, project.id);

      await assert.rejects(act, { message: `Project ${project.id} moved while its agent was starting.` });
      assert.deepEqual(
        { launches, agentSessionId: dependencies.projects.fetch(project.id).agentSessionId, deletedCount: deletedSessions.length },
        { launches: [], agentSessionId: sessionId, deletedCount: hasSession ? 0 : 1 },
      );
    },
    TEST_OPTIONS,
  );

  it('leaves the session that a project got meanwhile, and deletes its own', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, deletedSessions, runDuring } = setUpConversations();
    runDuring('createSession', () => void dependencies.projects.update(project.id, { agentSessionId: 'ses_other' }));

    const act = () => openConversation(dependencies, project.id);

    await assert.rejects(act, { message: `Project ${project.id} already has an agent session.` });
    assert.deepEqual(
      { launches, agentSessionId: dependencies.projects.fetch(project.id).agentSessionId, deletedCount: deletedSessions.length },
      { launches: [], agentSessionId: 'ses_other', deletedCount: 1 },
    );
  });

  it('deletes the session of a project that the user deleted meanwhile', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, deletedSessions, runDuring } = setUpConversations();
    runDuring('createSession', () => dependencies.projects.remove(project.id));

    await assert.rejects(() => openConversation(dependencies, project.id));

    assert.deepEqual({ launches, deletedCount: deletedSessions.length }, { launches: [], deletedCount: 1 });
  });

  it('starts no agent on a model that is not there, and creates no session', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, updates } = setUpConversations({ model: 'anthropic/claude-gone' });

    const act = () => openConversation(dependencies, project.id);

    await assert.rejects(act, new UserFacingError('errors.agents.modelUnavailable', { model: 'anthropic/claude-gone' }));
    assert.deepEqual({ launches, updates }, { launches: [], updates: [] });
  });

  it('tells what the agent does, and keeps how its turn ended with the project', TEST_OPTIONS, async () => {
    const { dependencies, project, listener } = setUpConversations();

    await openConversation(dependencies, project.id);
    const whileItWorks = dependencies.openConversations.readActivity(project.id);
    await listener.waitForAnswer();

    const { lastTurn } = dependencies.projects.fetch(project.id);
    assert.ok(whileItWorks?.workingSince);
    assert.deepEqual(
      {
        activity: dependencies.openConversations.readActivity(project.id),
        activityChanges: listener.countActivityChanges(),
        turns: listener.turns,
        lastOutcome: lastTurn?.outcome,
      },
      { activity: RESTING_ACTIVITY, activityChanges: 3, turns: [{ outcome: 'succeeded', reason: '' }], lastOutcome: 'succeeded' },
    );
  });

  it('numbers the changes from one agent to the next, after the number of the conversation that the window has', TEST_OPTIONS, async () => {
    const { dependencies, project, listener } = setUpConversations();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    await dependencies.openConversations.close([project.id]);
    const numbersBefore = [...listener.changeNumbers];

    const { changeNumber } = await openConversation(dependencies, project.id);
    await sendMessage(dependencies, project.id, generateMessageDraft({ text: 'Say hello.' }));
    await waitUntil('the agent answers', () => listener.turns.length === 2);

    const numbersAfter = listener.changeNumbers.slice(numbersBefore.length);
    assert.deepEqual(
      listener.changeNumbers,
      listener.changeNumbers.toSorted((one, other) => one - other),
    );
    assert.ok(Math.max(...numbersBefore) < changeNumber && changeNumber < Math.min(...numbersAfter));
  });

  it('starts another agent on the same conversation as the user asks, even while the agent works', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, listener, countRunning } = setUpConversations();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    await sendMessage(dependencies, project.id, generateMessageDraft({ text: 'Take your time.' }));
    await waitUntil('the agent writes', () => listener.conversation().entries.length === 4);

    const { conversation } = await restartAgent(dependencies, project.id);

    assert.deepEqual(
      {
        isSameSession: launches[0]?.sessionId === launches[1]?.sessionId,
        running: countRunning(),
        isWorking: conversation.isWorking,
        said: summarizeEntries(conversation).slice(0, 3),
        activity: dependencies.openConversations.readActivity(project.id),
        ended: listener.ended,
      },
      {
        isSameSession: true,
        running: 1,
        isWorking: false,
        said: [BRIEF_PROMPT, 'Done.', 'Take your time.'],
        activity: RESTING_ACTIVITY,
        ended: [],
      },
    );
  });

  it('starts an agent that had ended as the user asks for another one', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, listener } = setUpConversations();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    await dependencies.openConversations.close([project.id]);

    await restartAgent(dependencies, project.id);

    assert.equal(launches.length, 2);
  });

  it('says that the conversation is gone once the user deleted it elsewhere, then gives a new one that waits', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, updates, listener } = setUpConversations({ agentSessionId: 'ses_gone' });

    await assert.rejects(() => openConversation(dependencies, project.id), new UserFacingError('errors.agents.conversationGone'));
    const kept = dependencies.projects.fetch(project.id).agentSessionId;
    const { conversation } = await startNewConversation(dependencies, project.id);
    await setTimeout(LATE_CHANGE_MS);

    const { agentSessionId } = dependencies.projects.fetch(project.id);
    assert.deepEqual(
      { kept, sessions: launches.map(({ sessionId }) => sessionId), updates, entries: conversation.entries, turns: listener.turns },
      { kept: 'ses_gone', sessions: ['ses_gone', agentSessionId], updates: [null, agentSessionId], entries: [], turns: [] },
    );
    assert.notEqual(agentSessionId, 'ses_gone');
  });

  it('starts a new conversation while the agent works on the last one, which OpenCode keeps', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, listener, countRunning, deletedSessions } = setUpConversations();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    await sendMessage(dependencies, project.id, generateMessageDraft({ text: 'Take your time.' }));
    await waitUntil('the agent writes', () => listener.conversation().entries.length === 4);

    await startNewConversation(dependencies, project.id);

    const [last, next] = launches.map(({ sessionId }) => sessionId);
    assert.notEqual(next, last);
    assert.deepEqual(
      { kept: dependencies.projects.fetch(project.id).agentSessionId, running: countRunning(), deletedSessions, ended: listener.ended },
      { kept: next, running: 1, deletedSessions: [], ended: [] },
    );
  });

  it('has the agent of a new conversation read the brief as the user asks, or with their first message', TEST_OPTIONS, async () => {
    const { dependencies, project, listener, launches } = setUpConversations();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    const messages: string[] = [];

    for (const answer of [() => startOnBrief(dependencies, project.id), () => say(dependencies, project.id, 'Only count the tests.')]) {
      await startNewConversation(dependencies, project.id);
      const turnCount = listener.turns.length;
      await answer();
      await waitUntil('the agent answers', () => listener.turns.length > turnCount);
      const { conversation } = await openConversation(dependencies, project.id);
      messages.push(...summarizeEntries(conversation));
    }

    assert.deepEqual(messages, [BRIEF_PROMPT, 'Done.', 'Only count the tests.', 'Done.']);
    assert.equal(new Set(launches.map(({ sessionId }) => sessionId)).size, 3);
  });

  it('still waits for the user in a new conversation once devaim starts again', TEST_OPTIONS, async () => {
    const { dependencies, project } = setUpConversations();
    await startNewConversation(dependencies, project.id);
    await dependencies.openConversations.close([project.id]);

    const { conversation } = await openConversation(dependencies, project.id);

    assert.deepEqual(conversation.entries, []);
  });

  it('waits for the user once they deleted the conversation of a project that has had a turn', TEST_OPTIONS, async () => {
    const { dependencies, project, listener } = setUpConversations({
      lastTurn: { endedAt: '2026-12-27T10:00:00.000Z', outcome: 'succeeded' },
    });

    await openConversation(dependencies, project.id);
    await setTimeout(LATE_CHANGE_MS);

    const { conversation } = await openConversation(dependencies, project.id);
    assert.deepEqual({ entries: conversation.entries, turns: listener.turns }, { entries: [], turns: [] });
  });

  it('keeps the last conversation when a new one cannot start', TEST_OPTIONS, async () => {
    const { dependencies, project, listener, variables, countRunning } = setUpConversations();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    const { agentSessionId } = dependencies.projects.fetch(project.id);
    variables.DEVAIM_FAKE_OPENCODE_FAILING_ROUTE = 'GET /api/event';

    await assert.rejects(() => startNewConversation(dependencies, project.id));
    delete variables.DEVAIM_FAKE_OPENCODE_FAILING_ROUTE;
    const kept = dependencies.projects.fetch(project.id).agentSessionId;
    const { conversation } = await openConversation(dependencies, project.id);

    assert.deepEqual(
      { kept, said: summarizeEntries(conversation), running: countRunning() },
      { kept: agentSessionId, said: [BRIEF_PROMPT, 'Done.'], running: 1 },
    );
  });

  it('tells why a turn failed', TEST_OPTIONS, async () => {
    const { dependencies, project, listener } = setUpConversations();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();

    await sendMessage(dependencies, project.id, generateMessageDraft({ text: 'Fail now.' }));
    await waitUntil('the turn ends', () => listener.turns.length === 2);

    assert.deepEqual(listener.turns.at(-1), { outcome: 'failed', reason: 'Quota exceeded' });
  });

  it('tells no turn for a message that OpenCode refuses', TEST_OPTIONS, async () => {
    const { dependencies, project, listener, variables } = setUpConversations();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    await dependencies.openConversations.close([project.id]);
    variables.DEVAIM_FAKE_OPENCODE_FAILING_ROUTE = `POST /api/session/${dependencies.projects.fetch(project.id).agentSessionId}/prompt`;
    await openConversation(dependencies, project.id);
    const turnCount = listener.turns.length;

    await assert.rejects(() => sendMessage(dependencies, project.id, generateMessageDraft({ text: 'Say hello.' })));
    await setTimeout(LATE_CHANGE_MS);

    assert.deepEqual(
      { turnCount: listener.turns.length, activity: dependencies.openConversations.readActivity(project.id) },
      { turnCount, activity: RESTING_ACTIVITY },
    );
  });

  it('tells that the agent ended by itself in the middle of its turn, and starts it again at the next opening', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, listener, variables } = setUpConversations();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    await dependencies.openConversations.close([project.id]);
    listener.ended.length = 0;
    const { agentSessionId } = dependencies.projects.fetch(project.id);
    variables.DEVAIM_FAKE_OPENCODE_CRASHING_ROUTE = `POST /api/session/${agentSessionId}/interrupt`;
    const { agent } = await openAgent(dependencies, project.id);
    await agent.send({ text: 'Take your time.' });
    await waitUntil('the agent writes', () => listener.conversation().entries.length === 4);

    await assert.rejects(() => agent.stop());
    await waitUntil('devaim hears of the end', () => listener.ended.length > 0);
    const again = await openConversation(dependencies, project.id);

    assert.deepEqual(
      {
        ended: listener.ended,
        lastTurn: listener.turns.at(-1),
        launchCount: launches.length,
        again: summarizeEntries(again.conversation),
      },
      {
        ended: [project.id],
        lastTurn: { outcome: 'failed', reason: text('notifications.agentError.ended') },
        launchCount: 3,
        again: [BRIEF_PROMPT, 'Done.', 'Take your time.'],
      },
    );
  });

  it('records an interrupted approval before telling the window that the server ended', TEST_OPTIONS, async () => {
    // A delivered approval is waiting for its first permission when the server crashes.
    const { dependencies, project, listener, variables } = setUpConversations();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    await dependencies.openConversations.close([project.id]);
    listener.ended.length = 0;
    const sessionId = dependencies.projects.fetch(project.id).agentSessionId!;
    const implementationId = 'c61bf832-59e7-48d3-83fd-5336dee2ad32';
    const approval = { sessionId, implementationId, revision: 'reviewed' };
    dependencies.projects.update(project.id, { type: 'feature', planApproval: approval });
    variables.DEVAIM_FAKE_OPENCODE_CRASHING_ROUTE = `POST /api/session/${sessionId}/interrupt`;
    const { agent } = await openAgent(dependencies, project.id);
    await agent.send({
      text: 'Ask for a permission.',
      request: { kind: 'implement-plan', subject: null, implementationId },
    });
    await waitUntil('the implementation asks', () => listener.conversation().requests.length > 0);
    await assert.rejects(() => agent.stop());
    await waitUntil('devaim hears of the end', () => listener.ended.length > 0);

    // The window can offer a typed retry immediately, before another agent ever opens.
    assert.equal(findImplementationRequest(listener.conversation(), implementationId), 'interrupted');
    assert.deepEqual(dependencies.projects.fetch(project.id).planApproval, { ...approval, outcome: 'interrupted' });
    assert.equal(dependencies.openConversations.find(project.id), undefined);
  });
});

describe('createOpenConversations', () => {
  it('waits for an agent about to start, then ends it, and knows nothing more of what it did', TEST_OPTIONS, async () => {
    const { dependencies, project, countRunning } = setUpConversations();
    const opening = openConversation(dependencies, project.id);

    await dependencies.openConversations.close([project.id]);

    await opening;
    assert.deepEqual(
      { running: countRunning(), activity: dependencies.openConversations.readActivity(project.id) },
      { running: 0, activity: null },
    );
  });

  it('waits for an agent that is ending when devaim quits', TEST_OPTIONS, async () => {
    const { dependencies, project, countRunning } = setUpConversations();
    await openConversation(dependencies, project.id);
    void dependencies.openConversations.close([project.id]);

    await dependencies.openConversations.closeAll();

    assert.equal(countRunning(), 0);
  });

  it('ends every agent when devaim quits, and starts no other one', TEST_OPTIONS, async () => {
    const { dependencies, project, countRunning } = setUpConversations();
    const other = generateProject({ worktreePath: createTemporaryDirectory() });
    dependencies.projects.insert(other);
    await Promise.all([openConversation(dependencies, project.id), openConversation(dependencies, other.id)]);
    const runningBefore = countRunning();

    await dependencies.openConversations.closeAll();

    assert.deepEqual({ runningBefore, running: countRunning() }, { runningBefore: 2, running: 0 });
    await assert.rejects(() => openConversation(dependencies, project.id), {
      message: `devaim is quitting: the agent of ${project.id} does not start.`,
    });
  });
});

function say(dependencies: ConversationDependencies, projectId: string, text: string): Promise<void> {
  return sendMessage(dependencies, projectId, generateMessageDraft({ text }));
}

// The agent of a conversation that is open, or about to be.
async function openAgent(dependencies: ConversationDependencies, projectId: string) {
  await openConversation(dependencies, projectId);
  return dependencies.openConversations.open(projectId, () => Promise.reject(new Error('The conversation is open.')));
}

async function readSession(dependencies: ConversationDependencies, sessionId: string | null): Promise<unknown> {
  let model: unknown;
  await dependencies.opencode.updateSessionModel(sessionId ?? '', (current) => {
    model = current;
    return null;
  });
  return model;
}
