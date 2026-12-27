import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ModelInfo, Project } from '#shared/contract';
import { OPUS, setUpConversations, summarizeEntries } from '#test-support/conversations.ts';
import { generateConversation, generatePermissionRequest } from '#test-support/generators/conversation.ts';
import { generateModelInfo } from '#test-support/generators/model-list.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createIdleAgent } from '#test-support/running-agent.ts';
import { waitUntil } from '#test-support/wait-until.ts';
import { sendMessage, stopAgent } from './act-on-conversation.ts';
import { applyAgentSettings } from './apply-settings.ts';
import { openConversation } from './open-conversation.ts';

const SONNET = generateModelInfo({ id: 'anthropic/claude-sonnet-5-6', providerId: 'anthropic', variants: ['low', 'high'] });
const GPT = generateModelInfo({ id: 'openai/gpt-5', providerId: 'openai', variants: [] });
const MODELS: ModelInfo[] = [OPUS, SONNET, GPT];
const BRIEF_PROMPT = 'Read .devaim/brief.md and follow it.';
const TEST_OPTIONS = { timeout: 30_000 };

describe('applyAgentSettings', () => {
  itParam(
    'gives the agent ${value.title} from its next step on, without a restart',
    [
      {
        title: 'another model of its provider',
        changes: { model: SONNET.id, variant: 'low' },
        model: 'anthropic/claude-sonnet-5-6',
        variant: 'low',
      },
      { title: 'another effort', changes: { variant: null }, model: 'anthropic/claude-opus-5-5', variant: null },
    ],
    async ({ changes, model, variant }) => {
      const { dependencies, project, launches, listener, change } = await openProject();

      await change(changes);
      await sendMessage(dependencies, project.id, 'Say hello.');
      await waitUntil('the agent answers', () => listener.conversation().entries.length === 4 && !listener.conversation().isWorking);

      const step = listener.conversation().entries.at(-1);
      assert.deepEqual(
        {
          launchCount: launches.length,
          model: step?.kind === 'agent-step' && step.model,
          variant: step?.kind === 'agent-step' && step.variant,
        },
        { launchCount: 1, model, variant },
      );
    },
    TEST_OPTIONS,
  );

  itParam(
    'starts the agent again for ${value.title}, and the conversation goes on',
    [
      { title: 'another provider', changes: { model: GPT.id, variant: null }, provider: 'openai' },
      { title: 'the model of OpenCode', changes: { model: null, variant: null }, provider: undefined },
      { title: 'a connector turned off', changes: { disabledConnectors: ['mcp:opencode:docs'] }, provider: 'anthropic' },
    ],
    async ({ changes, provider }) => {
      const { dependencies, project, launches, change } = await openProject();

      await change(changes);
      // It waits for the new agent.
      await sendMessage(dependencies, project.id, 'Say hello.');
      const { conversation } = await openConversation(dependencies, project.id);

      const { policies = [] } = JSON.parse(launches[1]?.configContent ?? '{}') as { policies?: { effect: string; resource: string }[] };
      assert.deepEqual(
        {
          launchCount: launches.length,
          isSameSession: launches[0]?.sessionId === launches[1]?.sessionId,
          provider: policies.find(({ effect }) => effect === 'allow')?.resource,
          before: summarizeEntries(conversation).slice(0, 2),
        },
        { launchCount: 2, isSameSession: true, provider, before: [BRIEF_PROMPT, 'Done.'] },
      );
    },
    TEST_OPTIONS,
  );

  it('waits until the agent rests before it starts it again', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, listener, change } = await openProject();
    await sendMessage(dependencies, project.id, 'Take your time.');
    await waitUntil('the agent writes', () => listener.conversation().entries.length === 4);

    await change({ model: GPT.id, variant: null });
    const launchesWhileWorking = launches.length;
    await stopAgent(dependencies, project.id);
    await waitUntil('the agent starts again', () => launches.length === 2);

    assert.equal(launchesWhileWorking, 1);
  });

  it('allows what already waits once the user turns the auto mode on', TEST_OPTIONS, async () => {
    const { dependencies, project, listener, change } = await openProject();
    await sendMessage(dependencies, project.id, 'Ask for a permission.');
    await waitUntil('the agent asks', () => listener.conversation().requests.length === 1);

    await change({ isAutoMode: true });
    await waitUntil('the agent is done', () => !listener.conversation().isWorking);
    await sendMessage(dependencies, project.id, 'Ask for a permission.');
    await waitUntil('the agent is done again', () => !listener.conversation().isWorking);

    assert.deepEqual(summarizeEntries(listener.conversation()).slice(2), [
      'Ask for a permission.',
      'Done.',
      'Ask for a permission.',
      'Done.',
    ]);
  });

  it('applies the other settings when what waited has an answer already', async () => {
    let restartCount = 0;
    const agent = createIdleAgent({ answerPermission: () => Promise.reject(new Error('The agent no longer asks per_1.')) });
    const conversation = generateConversation({ isWorking: true, requests: [generatePermissionRequest()] });
    const opened = { agent, read: () => ({ conversation, changeNumber: 1 }), restartOnceIdle: () => void (restartCount += 1) };
    const dependencies = { openConversations: { find: async () => opened } } as unknown as Parameters<typeof applyAgentSettings>[0];
    const before = generateProject({ model: OPUS.id, isAutoMode: false });

    await applyAgentSettings(dependencies, before, { ...before, model: GPT.id, isAutoMode: true });

    assert.equal(restartCount, 1);
  });

  it('starts no agent for a project whose conversation is closed', TEST_OPTIONS, async () => {
    const { dependencies, project, launches } = setUpConversations({ model: OPUS.id }, MODELS);

    await applyAgentSettings(dependencies, project, { ...project, model: GPT.id });

    assert.deepEqual(launches, []);
  });

  it('tells that the agent ended when it cannot start again', TEST_OPTIONS, async () => {
    const { project, listener, variables, change } = await openProject();
    variables.DEVAIM_FAKE_OPENCODE_FAILING_ROUTE = 'GET /api/event';

    await change({ model: GPT.id, variant: null });
    await waitUntil('devaim hears of the end', () => listener.ended.length > 0);

    assert.deepEqual(listener.ended, [project.id]);
  });
});

// A project whose agent has read its brief, on Opus with a high effort.
async function openProject() {
  const opened = setUpConversations({ model: OPUS.id, variant: 'high' }, MODELS);
  const { dependencies, project, listener } = opened;
  await openConversation(dependencies, project.id);
  await listener.waitForAnswer();
  // As the window does: the project is saved, then its agent gets the change.
  const change = async (changes: Partial<Project>) => {
    const before = dependencies.projects.fetch(project.id);
    await applyAgentSettings(dependencies, before, dependencies.projects.update(project.id, changes));
  };
  return { ...opened, change };
}
