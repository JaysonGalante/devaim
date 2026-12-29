import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { Project } from '#shared/contract';
import { OPUS, setUpConversations, summarizeEntries } from '#test-support/conversations.ts';
import { generateModelInfo } from '#test-support/generators/model-list.ts';
import { generateMessageDraft } from '#test-support/generators/conversation.ts';
import { itParam } from '#test-support/it-param.ts';
import { waitUntil } from '#test-support/wait-until.ts';
import { sendMessage, stopAgent } from './act-on-conversation.ts';
import { applyAgentSettings } from './apply-settings.ts';
import { openConversation } from './open-conversation.ts';

const SONNET = generateModelInfo({ id: 'anthropic/claude-sonnet-5-6', providerId: 'anthropic', variants: ['low', 'high'] });
const GPT = generateModelInfo({ id: 'openai/gpt-5', providerId: 'openai', variants: [] });
const LONG_PROMPT = 'Take your time.';
const TEST_OPTIONS = { timeout: 30_000 };
// What the user takes at least from one button to the next.
const CLICK_MS = 50;
// More than devaim takes to see that an agent has stopped.
const LATE_STOP_MS = 500;

describe('the actions of the user that cross each other', () => {
  itParam(
    'have the agent answer a message sent while it stops, after ${value.title}',
    [
      { title: 'one stop', stopCount: 1 },
      { title: 'two stops', stopCount: 2 },
    ],
    async ({ stopCount }) => {
      const { dependencies, project, listener, countStops } = await openWorkingProject();
      const stops: Promise<void>[] = [];
      for (let count = 0; count < stopCount; count += 1) {
        stops.push(stopAgent(dependencies, project.id));
        await setTimeout(CLICK_MS);
      }

      await sendMessage(dependencies, project.id, generateMessageDraft({ text: LONG_PROMPT }));
      await Promise.all(stops);
      await setTimeout(LATE_STOP_MS);

      const conversation = listener.conversation();
      const stoppedRunCount = conversation.entries.filter(({ kind }) => kind === 'stopped-run').length;
      assert.deepEqual(
        { isWorking: conversation.isWorking, stoppedRunCount, stops: countStops() },
        // Two stops share one: each could stop the message.
        { isWorking: true, stoppedRunCount: 1, stops: 1 },
      );
    },
    TEST_OPTIONS,
  );

  it('give a message sent while the agent stops to the next agent, when one is due', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, listener, change } = await openWorkingProject();
    await change({ model: GPT.id, variant: null });

    const stopping = stopAgent(dependencies, project.id);
    await setTimeout(CLICK_MS);
    await Promise.all([stopping, sendMessage(dependencies, project.id, generateMessageDraft({ text: 'Say hello.' }))]);
    await waitUntil('the next agent answers', () => summarizeEntries(listener.conversation()).at(-1) === 'Done.');

    assert.deepEqual(
      { launchCount: launches.length, end: summarizeEntries(listener.conversation()).slice(-3) },
      { launchCount: 2, end: ['stopped-run', 'Say hello.', 'Done.'] },
    );
  });

  it('send a message although the stop before it failed', TEST_OPTIONS, async () => {
    const { dependencies, project, listener } = await openWorkingProject({ failingRoute: 'interrupt' });

    const stopping = assert.rejects(() => stopAgent(dependencies, project.id));
    await sendMessage(dependencies, project.id, generateMessageDraft({ text: 'Do this instead.' }));
    await stopping;
    await waitUntil('the message waits', () => listener.conversation().waitingMessages.length > 0);

    assert.deepEqual(
      listener.conversation().waitingMessages.map(({ text }) => text),
      ['Do this instead.'],
    );
  });

  it('stop an agent whose message is still on its way', TEST_OPTIONS, async () => {
    const { dependencies, project, listener } = await openWorkingProject({ slowRoute: 'prompt', isWorking: false });

    const sending = sendMessage(dependencies, project.id, generateMessageDraft({ text: LONG_PROMPT }));
    await setTimeout(CLICK_MS);
    await stopAgent(dependencies, project.id);
    await sending;
    await setTimeout(LATE_STOP_MS);

    assert.deepEqual(
      { isWorking: listener.conversation().isWorking, last: summarizeEntries(listener.conversation()).at(-1) },
      { isWorking: false, last: 'stopped-run' },
    );
  });

  it('start the agent again only once it has answered a message that was still on its way', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, listener, change } = await openWorkingProject({ slowRoute: 'prompt', isWorking: false });
    const launchesBefore = launches.length;

    const sending = sendMessage(dependencies, project.id, generateMessageDraft({ text: 'Say hello.' }));
    await setTimeout(CLICK_MS);
    await change({ model: GPT.id, variant: null });
    await sending;
    await waitUntil('the agent starts again', () => launches.length > launchesBefore);

    const last = listener.conversation().entries.at(-1);
    assert.deepEqual(
      {
        launchCount: launches.length,
        end: summarizeEntries(listener.conversation()).slice(-2),
        model: last?.kind === 'agent-step' && last.model,
      },
      { launchCount: launchesBefore + 1, end: ['Say hello.', 'Done.'], model: OPUS.id },
    );
  });

  itParam(
    'leave the last choice of the user when ${value.title} while devaim checks the one before',
    [
      { title: 'they change the effort', changes: { variant: 'high' }, switches: ['claude-sonnet-5-6#high', 'claude-sonnet-5-6#high'] },
      { title: 'they pick another provider', changes: { model: GPT.id, variant: null }, switches: [] },
      {
        title: 'they pick another provider for an agent that rests,',
        isWorking: false,
        changes: { model: GPT.id, variant: null },
        switches: [],
      },
    ],
    async ({ isWorking = true, changes, switches }) => {
      const { dependencies, switchedModels, change } = await openWorkingProject({ isWorking });
      const firstCheck = Promise.withResolvers<void>();
      let checkCount = 0;
      // A check asks whether the models of this computer run.
      dependencies.localModels.isRunning = async () => {
        checkCount += 1;
        if (checkCount === 1) await firstCheck.promise;
        return false;
      };

      const first = change({ model: SONNET.id, variant: 'low' });
      await waitUntil('devaim checks the model', () => checkCount === 1);
      await change(changes);
      firstCheck.resolve();
      await first;

      assert.deepEqual(switchedModels, switches);
    },
    TEST_OPTIONS,
  );
});

// A project whose agent works on a long answer, unless the test says otherwise.
async function openWorkingProject({
  failingRoute,
  slowRoute,
  isWorking = true,
}: { failingRoute?: string; slowRoute?: string; isWorking?: boolean } = {}) {
  const opened = setUpConversations({ model: OPUS.id, variant: 'high' }, [OPUS, SONNET, GPT]);
  const { dependencies, project, listener, variables } = opened;
  await openConversation(dependencies, project.id);
  await listener.waitForAnswer();
  if (failingRoute || slowRoute) {
    // OpenCode reads them as it starts.
    await dependencies.openConversations.close([project.id]);
    const buildRoute = (name: string) => `POST /api/session/${dependencies.projects.fetch(project.id).agentSessionId}/${name}`;
    if (failingRoute) variables.DEVAIM_FAKE_OPENCODE_FAILING_ROUTE = buildRoute(failingRoute);
    if (slowRoute) variables.DEVAIM_FAKE_OPENCODE_SLOW_ROUTE = buildRoute(slowRoute);
    await openConversation(dependencies, project.id);
  }
  if (isWorking) {
    await sendMessage(dependencies, project.id, generateMessageDraft({ text: LONG_PROMPT }));
    await waitUntil('the agent writes', () => listener.conversation().entries.length === 4);
  }
  const change = async (changes: Partial<Project>) => {
    const before = dependencies.projects.fetch(project.id);
    await applyAgentSettings(dependencies, before, dependencies.projects.update(project.id, changes));
  };
  return { ...opened, change };
}
