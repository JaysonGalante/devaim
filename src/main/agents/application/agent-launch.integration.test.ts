import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import type { SettingsChanges } from '#shared/contract';
import { createTestModelCatalogStore, createTestSettings, createTestSystem } from '#test-support/fakes.ts';
import { generateModelInfo } from '#test-support/generators/model-list.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { SessionModel } from '../domain/session-model.ts';
import { createFeaturePlanInstructionsFile } from '../infrastructure/agent-instructions-file.ts';
import { prepareAgentSession } from './agent-launch.ts';

const OPUS = generateModelInfo({ id: 'google-vertex/claude-opus-5-5@default', providerId: 'google-vertex', variants: ['high'] });

const TODO_TOOL = { pluginUrl: 'file:///plugins/devaim-todo', instructionsPath: '/plugins/devaim-todo/instructions.md' };

describe('prepareAgentSession', () => {
  it('goes on with the session of the project, with its model in the config and in the session', async () => {
    const { dependencies, alignedSessionIds } = setUp();
    const project = generateProject({ model: OPUS.id, variant: 'high', agentSessionId: 'ses_main' });

    const { sessionId, configContent, isNew } = await prepareAgentSession(dependencies, project, [OPUS]);

    const config = JSON.parse(configContent) as { agents?: { build?: { model?: string } } };
    assert.deepEqual(
      { sessionId, isNew, alignedSessionIds, model: config.agents?.build?.model },
      { sessionId: 'ses_main', isNew: false, alignedSessionIds: ['ses_main'], model: `${OPUS.id}#high` },
    );
  });

  itParam(
    'gives the agent its to-do list, and keeps the plan agent from editing, in ${value.title}',
    [
      { title: 'a new session', agentSessionId: null },
      { title: 'a session that goes on', agentSessionId: 'ses_main' },
    ],
    async ({ agentSessionId }) => {
      const { dependencies, featureInstructionsDirectory } = setUp();
      const project = generateProject({ agentSessionId, worktreePath: createTemporaryDirectory() });

      const { configContent } = await prepareAgentSession(dependencies, project, [OPUS]);

      const { agents, plugins, instructions } = JSON.parse(configContent) as {
        agents?: { plan?: { permissions?: unknown[] } };
        plugins?: string[];
        instructions?: string[];
      };
      assert.deepEqual(
        { plugins, instructions, planRule: agents?.plan?.permissions?.[0] },
        {
          plugins: [TODO_TOOL.pluginUrl],
          instructions: [TODO_TOOL.instructionsPath, path.join(featureInstructionsDirectory, `${encodeURIComponent(project.id)}.md`)],
          planRule: { action: 'edit', resource: '*', effect: 'deny' },
        },
      );
    },
  );

  it('gives the agent no to-do list once the user turned the steps off', async () => {
    const { dependencies, featureInstructionsDirectory } = setUp({ areAgentStepsShown: false });
    const project = generateProject({ worktreePath: createTemporaryDirectory() });

    const { configContent, hasSteps } = await prepareAgentSession(dependencies, project, [OPUS]);

    const { plugins, instructions } = JSON.parse(configContent) as { plugins?: string[]; instructions?: string[] };
    assert.deepEqual(
      { plugins, instructions, hasSteps },
      {
        plugins: undefined,
        instructions: [path.join(featureInstructionsDirectory, `${encodeURIComponent(project.id)}.md`)],
        hasSteps: false,
      },
    );
  });

  it('prepares the config and the model of the session at the same time, and is ready once both are', async () => {
    const { dependencies } = setUp();
    const [configRead, modelSwitch] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const started: string[] = [];
    dependencies.opencode.fetchMcpServers = async () => {
      started.push('config');
      await configRead.promise;
      return {};
    };
    dependencies.opencode.updateSessionModel = async () => {
      started.push('model');
      await modelSwitch.promise;
      return null;
    };
    let isReady = false;

    const preparing = prepareAgentSession(dependencies, generateProject({ agentSessionId: 'ses_main' }), [OPUS]).then(() => {
      isReady = true;
    });
    await setImmediate();
    const startedTogether = started.toSorted();
    configRead.resolve();
    await setImmediate();
    const isReadyBeforeModel = isReady;
    modelSwitch.resolve();
    await preparing;

    assert.deepEqual({ startedTogether, isReadyBeforeModel }, { startedTogether: ['config', 'model'], isReadyBeforeModel: false });
  });

  itParam(
    'starts a session for a project without one, on ${value.label}',
    [
      {
        label: 'its model',
        choice: { model: OPUS.id, variant: 'high' },
        model: { providerID: 'google-vertex', id: 'claude-opus-5-5@default', variant: 'high' },
      },
      { label: 'the model that OpenCode picks', choice: { model: null, variant: null }, model: null },
    ],
    async ({ choice, model }) => {
      const { dependencies, createdSessions } = setUp();
      const project = generateProject({ ...choice, agentSessionId: null });

      const { sessionId, isNew } = await prepareAgentSession(dependencies, project, [OPUS]);

      assert.deepEqual(
        { sessionId, isNew, createdSessions },
        { sessionId: 'ses_new', isNew: true, createdSessions: [{ directory: project.worktreePath, model }] },
      );
    },
  );
});

function setUp(settings: SettingsChanges = {}) {
  const directory = createTemporaryDirectory();
  const featureInstructionsDirectory = path.join(directory, 'feature-plan-instructions');
  const alignedSessionIds: string[] = [];
  const createdSessions: Array<{ directory: string; model: SessionModel | null }> = [];
  const dependencies = {
    featurePlanInstructions: createFeaturePlanInstructionsFile(() => featureInstructionsDirectory),
    settings: createTestSettings(directory, settings),
    claude: { readMcpServers: () => ({}) },
    localModels: { isRunning: async () => false },
    savedModelCatalog: createTestModelCatalogStore(),
    agentInstructions: { write: () => null },
    memoryFiles: { indexPath: () => path.join(directory, 'MEMORY.md') },
    system: createTestSystem({ isCommandInstalled: () => false }),
    todoTool: TODO_TOOL,
    opencode: {
      environment: () => ({}),
      fetchMcpServers: async () => ({}),
      async createSession(sessionDirectory: string, model: SessionModel | null) {
        createdSessions.push({ directory: sessionDirectory, model });
        return 'ses_new';
      },
      async updateSessionModel(sessionId: string) {
        alignedSessionIds.push(sessionId);
        return null;
      },
    },
  } as unknown as Parameters<typeof prepareAgentSession>[0];
  return { dependencies, alignedSessionIds, createdSessions, featureInstructionsDirectory };
}
