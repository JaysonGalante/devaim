import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ModelInfo, Project, ScheduledTask } from '#shared/contract';
import { createTestCollection, createTestSettings } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { clearStaleVariants } from './stale-variants.ts';

const OPUS_4_5: ModelInfo = {
  id: 'anthropic/claude-opus-4-5',
  name: 'Claude Opus 4.5',
  providerId: 'anthropic',
  variants: ['low', 'medium', 'high'],
};
const VERTEX_OPUS_5_5: ModelInfo = {
  id: 'google-vertex/claude-opus-5-5@default',
  name: 'Claude Opus 5.5',
  providerId: 'google-vertex',
  variants: ['low', 'high', 'max'],
};

describe('clearStaleVariants', () => {
  it('clears the efforts that the models no longer offer, and returns what it changed', async () => {
    const directory = createTemporaryDirectory();
    const dependencies = {
      settings: createTestSettings(directory, { defaultModel: OPUS_4_5.id, defaultVariant: 'max' }),
      projects: createTestCollection<Project>(directory, 'project'),
      tasks: createTestCollection<ScheduledTask>(directory, 'task'),
      localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
      opencode: { listModels: async () => [OPUS_4_5, VERTEX_OPUS_5_5] },
    };
    dependencies.projects.insert(generateProject({ id: 'opus-max', model: OPUS_4_5.id, variant: 'max' }));
    dependencies.projects.insert(generateProject({ id: 'vertex-max', model: VERTEX_OPUS_5_5.id, variant: 'max' }));
    dependencies.tasks.insert(generateScheduledTask({ id: 'opus-high', model: OPUS_4_5.id, variant: 'high' }));
    dependencies.tasks.insert(generateScheduledTask({ id: 'unknown-max', model: 'openai/gpt-5', variant: 'max' }));

    const changes = await clearStaleVariants(dependencies);

    assert.deepEqual(
      {
        changedDefaultVariant: changes.settings?.defaultVariant,
        changedProjects: changes.projects.map(({ id, variant }) => ({ id, variant })),
        changedTasks: changes.tasks.map(({ id }) => id),
        storedProjects: dependencies.projects.fetchAll().map(({ id, variant }) => ({ id, variant })),
        storedTasks: dependencies.tasks.fetchAll().map(({ id, variant }) => ({ id, variant })),
      },
      {
        changedDefaultVariant: null,
        changedProjects: [{ id: 'opus-max', variant: null }],
        changedTasks: [],
        storedProjects: [
          { id: 'vertex-max', variant: 'max' },
          { id: 'opus-max', variant: null },
        ],
        storedTasks: [
          { id: 'unknown-max', variant: 'max' },
          { id: 'opus-high', variant: 'high' },
        ],
      },
    );
  });
});
