import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTestModelCatalogStore, createTestSettings } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { SessionModel } from '../domain/session-model.ts';
import { fetchModelCatalog } from './model-catalog.ts';
import { alignResumedSessionModel } from './resumed-session.ts';

const OPUS_4_5 = { id: 'anthropic/claude-opus-4-5', name: 'Claude Opus 4.5', providerId: 'anthropic', variants: ['low', 'medium', 'high'] };

function setUpSession(current: SessionModel | null, { isAnswering = true } = {}) {
  const switchedModels: SessionModel[] = [];
  const dependencies = {
    settings: createTestSettings(createTemporaryDirectory()),
    savedModelCatalog: createTestModelCatalogStore(),
    localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
    opencode: {
      listModels: async () => [OPUS_4_5],
      async updateSessionModel(_sessionId: string, buildModel: (model: SessionModel | null) => SessionModel | null) {
        if (!isAnswering) throw new Error('OpenCode stopped its server with the exit code 1.');
        const model = buildModel(current);
        if (model) switchedModels.push(model);
        return model;
      },
    },
  };
  return { dependencies, switchedModels };
}

describe('alignResumedSessionModel', () => {
  it('gives a resumed session the model and the effort that the project switched to', async () => {
    const { dependencies, switchedModels } = setUpSession({ providerID: 'openai', id: 'gpt-5', variant: 'low' });

    await alignResumedSessionModel(dependencies, generateProject({ agentSessionId: 'ses_main', model: OPUS_4_5.id, variant: 'high' }));

    assert.deepEqual(switchedModels, [{ providerID: 'anthropic', id: 'claude-opus-4-5', variant: 'high' }]);
  });

  it('leaves a session that already runs the model of its project as it is', async () => {
    const { dependencies, switchedModels } = setUpSession({ providerID: 'anthropic', id: 'claude-opus-4-5', variant: 'high' });

    await alignResumedSessionModel(dependencies, generateProject({ agentSessionId: 'ses_main', model: OPUS_4_5.id, variant: 'high' }));

    assert.deepEqual(switchedModels, []);
  });

  it('checks the effort of a session at once against the last list of models, when the project has no model', async () => {
    const { dependencies, switchedModels } = setUpSession({ providerID: 'anthropic', id: 'claude-opus-4-5', variant: 'max' });
    await fetchModelCatalog(dependencies, { refresh: false });
    dependencies.opencode = { ...dependencies.opencode, listModels: () => new Promise<never>(() => {}) };

    await alignResumedSessionModel(dependencies, generateProject({ agentSessionId: 'ses_main', model: null }));

    assert.deepEqual(switchedModels, [{ providerID: 'anthropic', id: 'claude-opus-4-5' }]);
  });

  it('lets the agent start when OpenCode cannot switch the model', async () => {
    const { dependencies } = setUpSession(null, { isAnswering: false });

    const act = () =>
      alignResumedSessionModel(dependencies, generateProject({ agentSessionId: 'ses_main', model: OPUS_4_5.id, variant: null }));

    await assert.doesNotReject(act);
  });
});
