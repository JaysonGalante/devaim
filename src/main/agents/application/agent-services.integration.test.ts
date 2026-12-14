import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Project } from '#shared/contract';
import { createScriptedConfirmation, createTestCollection, createTestSettings } from '#test-support/fakes.ts';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { fetchModelCatalog, listSessionHistory } from './agent-services.ts';
import type { OpencodeSession } from './ports.ts';

type ServiceDependencies = Parameters<typeof listSessionHistory>[0];

function setUpHistory(sessions: OpencodeSession[]) {
  const directory = createTemporaryDirectory();
  return {
    settings: createTestSettings(directory, { repoPath: directory }),
    projects: createTestCollection<Project>(directory, 'project'),
    confirmation: createScriptedConfirmation(),
    opencode: { listSessions: async () => sessions },
  } as unknown as ServiceDependencies;
}

describe('listSessionHistory', () => {
  it('lists a session that OpenCode has not titled yet with an empty title and its project', async () => {
    const project = generateProject({ worktreePath: '/worktrees/42-invitations' });
    const dependencies = setUpHistory([
      { id: 'ses_main', created: Date.UTC(2026, 11, 14, 9), updated: Date.UTC(2026, 11, 14, 10), directory: '/worktrees/42-invitations' },
    ]);
    dependencies.projects.insert(project);

    const sessions = await listSessionHistory(dependencies);

    assert.deepEqual(sessions, [
      {
        id: 'ses_main',
        title: '',
        directory: '/worktrees/42-invitations',
        updatedAt: '2026-12-14T10:00:00.000Z',
        projectTitle: project.issue.title,
      },
    ]);
  });
});

describe('fetchModelCatalog', () => {
  it('lists the models again when the provider selection changes, and reuses the list otherwise', async () => {
    let isOllamaRunning = false;
    const configContents: string[] = [];
    const dependencies = {
      settings: { fetchProviderKeys: () => ({}) },
      opencode: {
        listModels: async (configContent: string) => {
          configContents.push(configContent);
          return [];
        },
      },
      localModels: {
        baseUrl: 'http://127.0.0.1:11434',
        isRunning: async () => isOllamaRunning,
        listModels: async () => [generateOllamaModel({ name: 'qwen3:4b' })],
      },
    } as unknown as Parameters<typeof fetchModelCatalog>[0];
    await fetchModelCatalog(dependencies, { refresh: true });
    await fetchModelCatalog(dependencies, { refresh: false });
    isOllamaRunning = true;

    await fetchModelCatalog(dependencies, { refresh: false });

    assert.deepEqual(
      configContents.map((configContent) => Object.keys((JSON.parse(configContent) as { providers?: object }).providers ?? {})),
      [[], ['ollama']],
    );
  });

  it('shares a model list that OpenCode is still building', async () => {
    let listingCount = 0;
    const dependencies = {
      settings: { fetchProviderKeys: () => ({}) },
      opencode: {
        listModels: async () => {
          listingCount += 1;
          await new Promise((resolve) => setTimeout(resolve, 50));
          return [{ id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: [] }];
        },
      },
      localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
    } as unknown as Parameters<typeof fetchModelCatalog>[0];

    const catalogs = await Promise.all([
      fetchModelCatalog(dependencies, { refresh: true }),
      fetchModelCatalog(dependencies, { refresh: false }),
    ]);

    assert.deepEqual({ listingCount, isShared: catalogs[0] === catalogs[1] }, { listingCount: 1, isShared: true });
  });
});
