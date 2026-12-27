import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it, mock } from 'node:test';
import { createOpencodeConfigTarget } from '#main/migration/infrastructure/opencode-config-target.ts';
import type { Project, ScheduledTask } from '#shared/contract';
import { createTestCollection, createTestSettings } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory, createUnmanagedTemporaryDirectory, removeTemporaryDirectory } from '#test-support/temporary.ts';
import { migrateLegacyModelIds } from './legacy-model-ids.ts';

function setUpOpencode1Data({ breakConfig = (_configDirectory: string) => {} } = {}) {
  const directory = createTemporaryDirectory();
  const configDirectory = createUnmanagedTemporaryDirectory('devaim-opencode-');
  after(() => {
    fs.chmodSync(configDirectory, 0o700);
    removeTemporaryDirectory(configDirectory);
  });
  fs.writeFileSync(
    path.join(configDirectory, 'opencode.json'),
    JSON.stringify({ model: 'google-vertex-anthropic/claude-sonnet-5-5@default', small_model: 'anthropic/claude-haiku-5-5' }),
  );
  breakConfig(configDirectory);
  const dependencies = {
    opencodeConfig: createOpencodeConfigTarget(configDirectory),
    settings: createTestSettings(directory, { defaultModel: 'google-vertex-anthropic/claude-sonnet-5-5@default', defaultVariant: 'high' }),
    projects: createTestCollection<Project>(directory, 'project'),
    tasks: createTestCollection<ScheduledTask>(directory, 'task'),
    projectsPath: path.join(directory, 'projects.json'),
  };
  dependencies.projects.insert(generateProject({ id: 'vertex-claude', model: 'google-vertex-anthropic/claude-opus-5-5@default' }));
  dependencies.projects.insert(generateProject({ id: 'opencode-default', model: null }));
  dependencies.tasks.insert(generateScheduledTask({ id: 'azure-task', model: 'azure-cognitive-services/gpt-6.2-astra', variant: 'low' }));
  dependencies.tasks.insert(generateScheduledTask({ id: 'claude-task', model: 'anthropic/claude-opus-5-5' }));
  return dependencies;
}

function readModels(dependencies: ReturnType<typeof setUpOpencode1Data>) {
  return { globalConfig: dependencies.opencodeConfig.readConfig(), ...readDevaimModels(dependencies) };
}

function readDevaimModels(dependencies: ReturnType<typeof setUpOpencode1Data>) {
  const { defaultModel, defaultVariant } = dependencies.settings.fetch();
  return {
    defaultModel,
    defaultVariant,
    projects: dependencies.projects.fetchAll().map(({ id, model }) => ({ id, model })),
    tasks: dependencies.tasks.fetchAll().map(({ id, model, variant }) => ({ id, model, variant })),
  };
}

const OPENCODE_2_MODELS = {
  globalConfig: { model: 'google-vertex/claude-sonnet-5-5@default', small_model: 'anthropic/claude-haiku-5-5' },
  defaultModel: 'google-vertex/claude-sonnet-5-5@default',
  defaultVariant: 'high',
  projects: [
    { id: 'opencode-default', model: null },
    { id: 'vertex-claude', model: 'google-vertex/claude-opus-5-5@default' },
  ],
  tasks: [
    { id: 'claude-task', model: 'anthropic/claude-opus-5-5', variant: null },
    { id: 'azure-task', model: 'azure/gpt-6.2-astra', variant: 'low' },
  ],
};

describe('migrateLegacyModelIds', () => {
  it('moves the models of the providers that OpenCode 2 renamed, in devaim and in the global OpenCode config', () => {
    const dependencies = setUpOpencode1Data();

    migrateLegacyModelIds(dependencies);

    assert.deepEqual(readModels(dependencies), OPENCODE_2_MODELS);
  });

  it('changes nothing when it runs again', () => {
    const dependencies = setUpOpencode1Data();
    migrateLegacyModelIds(dependencies);

    migrateLegacyModelIds(dependencies);

    assert.deepEqual(readModels(dependencies), OPENCODE_2_MODELS);
  });

  itParam(
    'still moves the models of devaim, with a warning, when ${value.label}',
    [
      {
        label: 'the global OpenCode config is a folder',
        breakConfig: (configDirectory: string) => {
          fs.rmSync(path.join(configDirectory, 'opencode.json'));
          fs.mkdirSync(path.join(configDirectory, 'opencode.json'));
        },
        expectedWarning: /^Could not move the models of the global OpenCode config to the providers of OpenCode 2: Error: EISDIR/,
      },
      {
        label: 'devaim cannot read the global OpenCode config',
        breakConfig: (configDirectory: string) => fs.chmodSync(path.join(configDirectory, 'opencode.json'), 0o000),
        expectedWarning: /^Could not move the models of the global OpenCode config to the providers of OpenCode 2: Error: EACCES/,
      },
      {
        label: 'devaim cannot write the folder of the global OpenCode config',
        breakConfig: (configDirectory: string) => fs.chmodSync(configDirectory, 0o500),
        expectedWarning: /^Could not move the models of the global OpenCode config to the providers of OpenCode 2: Error: EACCES/,
      },
    ],
    ({ breakConfig, expectedWarning }) => {
      const warn = mock.method(console, 'warn', () => {});
      after(() => warn.mock.restore());
      const dependencies = setUpOpencode1Data({ breakConfig });

      migrateLegacyModelIds(dependencies);

      const { globalConfig: _globalConfig, ...devaimModels } = OPENCODE_2_MODELS;
      assert.deepEqual(readDevaimModels(dependencies), devaimModels);
      assert.equal(warn.mock.callCount(), 1);
      assert.match(String(warn.mock.calls[0]?.arguments.join(' ')), expectedWarning);
    },
  );

  it('leaves the projects in a file that it cannot read, and still moves the models of the rest, so that the window opens', () => {
    const warn = mock.method(console, 'warn', () => {});
    after(() => warn.mock.restore());
    const dependencies = setUpOpencode1Data();
    fs.writeFileSync(dependencies.projectsPath, '{ damaged');

    migrateLegacyModelIds(dependencies);

    const { defaultModel } = dependencies.settings.fetch();
    assert.deepEqual(
      { defaultModel, tasks: dependencies.tasks.fetchAll().map(({ model }) => model), config: dependencies.opencodeConfig.readConfig() },
      {
        defaultModel: OPENCODE_2_MODELS.defaultModel,
        tasks: OPENCODE_2_MODELS.tasks.map(({ model }) => model),
        config: OPENCODE_2_MODELS.globalConfig,
      },
    );
    assert.equal(fs.readFileSync(dependencies.projectsPath, 'utf8'), '{ damaged');
    assert.equal(warn.mock.callCount(), 1);
    assert.match(String(warn.mock.calls[0]?.arguments[0]), /^Could not move the models of the projects /);
  });
});
