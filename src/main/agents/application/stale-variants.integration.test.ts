import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it, mock } from 'node:test';
import type { ModelInfo, Project, ScheduledTask } from '#shared/contract';
import { createTestCollection, createTestModelCatalogStore, createTestSettings } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { clearStaleVariants, clearStaleVariantsFromCatalog } from './stale-variants.ts';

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
      savedModelCatalog: createTestModelCatalogStore(),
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

  itParam(
    'leaves the owners in a file that it cannot read, so that the window still gets the models: ${value.damaged}',
    [
      {
        damaged: 'projects',
        cleared: { projects: [], tasks: ['task-max'] },
        warning: 'Could not check the efforts of the projects against the models of OpenCode:',
      },
      {
        damaged: 'tasks',
        cleared: { projects: ['project-max'], tasks: [] },
        warning: 'Could not check the efforts of the scheduled tasks against the models of OpenCode:',
      },
    ],
    ({ damaged, cleared, warning }) => {
      const warn = mock.method(console, 'warn', () => {});
      after(() => warn.mock.restore());
      const directory = createTemporaryDirectory();
      const owners = {
        settings: createTestSettings(directory, {}),
        projects: createTestCollection<Project>(directory, 'project'),
        tasks: createTestCollection<ScheduledTask>(directory, 'task'),
      };
      owners.projects.insert(generateProject({ id: 'project-max', model: OPUS_4_5.id, variant: 'max' }));
      owners.tasks.insert(generateScheduledTask({ id: 'task-max', model: OPUS_4_5.id, variant: 'max' }));
      fs.writeFileSync(path.join(directory, `${damaged}.json`), '{ damaged');

      const { projects, tasks } = clearStaleVariantsFromCatalog(owners, [OPUS_4_5]);

      assert.deepEqual({ projects: projects.map(({ id }) => id), tasks: tasks.map(({ id }) => id) }, cleared);
      assert.deepEqual(
        warn.mock.calls.map(({ arguments: [message] }) => message),
        [warning],
      );
    },
  );

  it('checks the efforts against the models that OpenCode lists now, not against the list of the last run', async () => {
    const directory = createTemporaryDirectory();
    const lastRun = {
      settings: createTestSettings(directory),
      projects: createTestCollection<Project>(directory, 'project'),
      tasks: createTestCollection<ScheduledTask>(directory, 'task'),
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
      opencode: { listModels: async () => [OPUS_4_5] },
    };
    await clearStaleVariants(lastRun);
    lastRun.projects.insert(generateProject({ id: 'opus-high', model: OPUS_4_5.id, variant: 'high' }));

    const { projects } = await clearStaleVariants({
      ...lastRun,
      opencode: { listModels: async () => [{ ...OPUS_4_5, variants: ['low'] }] },
    });

    assert.deepEqual(
      projects.map(({ id, variant }) => ({ id, variant })),
      [{ id: 'opus-high', variant: null }],
    );
  });

  it('clears xhigh for claude-agent across the default model, projects and tasks when Claude Code does not accept it', async () => {
    const directory = createTemporaryDirectory();
    const claudeOpus: ModelInfo = {
      id: 'claude-agent/opus',
      name: 'Opus 5.5',
      providerId: 'claude-agent',
      variants: ['low', 'medium', 'high', 'xhigh', 'max'],
    };
    const dependencies = {
      settings: createTestSettings(directory, { defaultModel: claudeOpus.id, defaultVariant: 'xhigh' }),
      projects: createTestCollection<Project>(directory, 'project'),
      tasks: createTestCollection<ScheduledTask>(directory, 'task'),
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
      opencode: { listModels: async () => [claudeOpus] },
      claude: { fetchSupportedEfforts: async () => ['low', 'medium', 'high', 'max'] },
    };
    dependencies.projects.insert(generateProject({ id: 'claude-xhigh', model: claudeOpus.id, variant: 'xhigh' }));
    dependencies.projects.insert(generateProject({ id: 'claude-high', model: claudeOpus.id, variant: 'high' }));
    dependencies.tasks.insert(generateScheduledTask({ id: 'task-xhigh', model: claudeOpus.id, variant: 'xhigh' }));

    const changes = await clearStaleVariants(dependencies);

    assert.deepEqual(
      {
        defaultModel: dependencies.settings.fetch().defaultModel,
        defaultVariant: changes.settings?.defaultVariant,
        clearedProjects: changes.projects.map(({ id, variant }) => ({ id, variant })),
        clearedTasks: changes.tasks.map(({ id, variant }) => ({ id, variant })),
        keptProjectVariant: dependencies.projects.fetch('claude-high').variant,
      },
      {
        defaultModel: claudeOpus.id,
        defaultVariant: null,
        clearedProjects: [{ id: 'claude-xhigh', variant: null }],
        clearedTasks: [{ id: 'task-xhigh', variant: null }],
        keptProjectVariant: 'high',
      },
    );
  });
});
