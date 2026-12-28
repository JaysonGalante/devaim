import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createTestModelCatalogStore, createTestSettings, createTestSystem } from '#test-support/fakes.ts';
import { generateModelInfo } from '#test-support/generators/model-list.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { prepareAgentSession } from './agent-launch.ts';

const OPUS = generateModelInfo({ id: 'google-vertex/claude-opus-5-5@default', providerId: 'google-vertex', variants: ['high'] });

describe('prepareAgentSession', () => {
  it('goes on with the session of the project, with its model in the config and in the session', async () => {
    const { dependencies, alignedSessionIds } = setUp();
    const project = generateProject({ model: OPUS.id, variant: 'high', agentSessionId: 'ses_main' });

    const { sessionId, configContent, isNew } = await prepareAgentSession(dependencies, project, [OPUS], { pluginUrls: [] });

    const config = JSON.parse(configContent) as { agents?: { build?: { model?: string } } };
    assert.deepEqual(
      { sessionId, isNew, alignedSessionIds, model: config.agents?.build?.model },
      { sessionId: 'ses_main', isNew: false, alignedSessionIds: ['ses_main'], model: `${OPUS.id}#high` },
    );
  });

  it('prepares the config and the model of the session at the same time, and is ready once both are', async () => {
    const { dependencies } = setUp();
    const [configRead, modelSwitch] = [Promise.withResolvers<void>(), Promise.withResolvers<null>()];
    dependencies.opencode.fetchMcpServers = async () => (configRead.resolve(), {});
    dependencies.opencode.updateSessionModel = () => modelSwitch.promise;
    let isReady = false;

    const preparing = prepareAgentSession(dependencies, generateProject({ agentSessionId: 'ses_main' }), [OPUS], { pluginUrls: [] }).then(
      () => (isReady = true),
    );
    await configRead.promise;
    await setImmediate();
    const isReadyBeforeModel = isReady;
    modelSwitch.resolve(null);
    await preparing;

    assert.deepEqual({ isReadyBeforeModel, isReady }, { isReadyBeforeModel: false, isReady: true });
  });
});

function setUp() {
  const directory = createTemporaryDirectory();
  const alignedSessionIds: string[] = [];
  const dependencies = {
    settings: createTestSettings(directory),
    claude: { readMcpServers: () => ({}) },
    localModels: { isRunning: async () => false },
    savedModelCatalog: createTestModelCatalogStore(),
    agentInstructions: { write: () => null },
    memoryFiles: { indexPath: () => path.join(directory, 'MEMORY.md') },
    system: createTestSystem({ isCommandInstalled: () => false }),
    opencode: {
      environment: () => ({}),
      fetchMcpServers: async () => ({}),
      async updateSessionModel(sessionId: string) {
        alignedSessionIds.push(sessionId);
        return null;
      },
    },
  } as unknown as Parameters<typeof prepareAgentSession>[0];
  return { dependencies, alignedSessionIds };
}
