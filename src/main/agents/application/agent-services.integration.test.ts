import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Project } from '#shared/contract';
import { rawText } from '#shared/i18n/text.ts';
import {
  createClosedConversations,
  createScriptedConfirmation,
  createTestCollection,
  createTestModelCatalogStore,
  createTestSettings,
} from '#test-support/fakes.ts';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { deleteLocalModel, deleteSession, listSessionHistory } from './agent-services.ts';
import { fetchModelCatalog } from './model-catalog.ts';
import type { OpencodeSession } from './ports.ts';

type ServiceDependencies = Parameters<typeof deleteSession>[0];

function setUpHistory(sessions: OpencodeSession[]) {
  const directory = createTemporaryDirectory();
  return {
    settings: createTestSettings(directory, { repoPath: directory }),
    projects: createTestCollection<Project>(directory, 'project'),
    confirmation: createScriptedConfirmation(),
    openConversations: createClosedConversations(),
    // OpenCode gives the last sessions, as many as asked.
    opencode: { listSessions: async (_directory: string, count: number) => sessions.slice(0, count) },
  } as unknown as ServiceDependencies;
}

describe('listSessionHistory', () => {
  it('lists a session that OpenCode has not titled yet with an empty title and its project', async () => {
    const project = generateProject({ worktreePath: '/worktrees/42-invitations' });
    const dependencies = setUpHistory([{ id: 'ses_main', updated: Date.UTC(2026, 11, 14, 10), directory: '/worktrees/42-invitations' }]);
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

  it('holds the last 300', async () => {
    const sessions = Array.from({ length: 301 }, (_, index) => ({ id: `ses_${index}`, updated: 0, directory: '/worktrees/42' }));

    const history = await listSessionHistory(setUpHistory(sessions));

    assert.deepEqual({ count: history.length, last: history.at(-1)?.id }, { count: 300, last: 'ses_299' });
  });
});

describe('deleteSession', () => {
  it('ends the agent of the project that has the session, then deletes the session', async () => {
    const openConversations = createClosedConversations();
    const deleted: { sessionId: string; endedAgents: string[] }[] = [];
    const dependencies = {
      ...setUpHistory([]),
      openConversations,
      opencode: {
        deleteSession: async (sessionId: string) => void deleted.push({ sessionId, endedAgents: [...openConversations.endedProjectIds] }),
      },
    } as unknown as ServiceDependencies;
    const project = generateProject({ agentSessionId: 'ses_main' });
    dependencies.projects.insert(project);
    dependencies.projects.insert(generateProject({ agentSessionId: 'ses_other' }));

    await deleteSession(dependencies, 'ses_main', rawText('Fix the invite'));

    assert.deepEqual(deleted, [{ sessionId: 'ses_main', endedAgents: [project.id] }]);
    assert.equal(dependencies.projects.fetch(project.id).agentSessionId, null);
  });

  it('keeps the session of a project when OpenCode cannot delete it', async () => {
    const dependencies = {
      ...setUpHistory([]),
      opencode: { deleteSession: () => Promise.reject(new Error('The database is locked.')) },
    } as unknown as ServiceDependencies;
    const project = generateProject({ agentSessionId: 'ses_main' });
    dependencies.projects.insert(project);

    const act = () => deleteSession(dependencies, 'ses_main', rawText('Fix the invite'));

    await assert.rejects(act, { message: 'The database is locked.' });
    assert.equal(dependencies.projects.fetch(project.id).agentSessionId, 'ses_main');
  });
});

describe('deleteLocalModel', () => {
  it('invalidates the model catalog and leaves other providers default model and projects untouched', async () => {
    const directory = createTemporaryDirectory();
    const settings = createTestSettings(directory, { defaultModel: 'claude-agent/opus', defaultVariant: 'high' });
    const projects = createTestCollection<Project>(directory, 'project');
    projects.insert(generateProject({ id: 'claude-project', model: 'claude-agent/opus', variant: 'high' }));
    let ollamaModels = [generateOllamaModel({ name: 'qwen3:4b' })];
    let listCalls = 0;
    const dependencies = {
      settings,
      projects,
      confirmation: createScriptedConfirmation([true]),
      opencode: {
        listModels: async () => {
          listCalls += 1;
          return [
            { id: 'claude-agent/opus', name: 'Opus 5.5', providerId: 'claude-agent', variants: ['low', 'medium', 'high', 'max'] },
            ...ollamaModels.map((model) => ({ id: `ollama/${model.name}`, name: model.name, providerId: 'ollama', variants: [] })),
          ];
        },
      },
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: {
        baseUrl: 'http://127.0.0.1:11434',
        isRunning: async () => true,
        listModels: async () => ollamaModels,
        deleteModel: async (name: string) => {
          ollamaModels = ollamaModels.filter((model) => model.name !== name);
        },
      },
    } as unknown as ServiceDependencies;

    const before = await fetchModelCatalog(dependencies, { refresh: true });
    const deleted = await deleteLocalModel(dependencies, 'qwen3:4b');
    const after = await fetchModelCatalog(dependencies, { refresh: false });

    assert.deepEqual(
      {
        deleted,
        listCalls,
        beforeIds: before.map((model) => model.id),
        afterIds: after.map((model) => model.id),
        defaultModel: settings.fetch().defaultModel,
        defaultVariant: settings.fetch().defaultVariant,
        projectModel: projects.fetch('claude-project').model,
        projectVariant: projects.fetch('claude-project').variant,
      },
      {
        deleted: true,
        listCalls: 2,
        beforeIds: ['claude-agent/opus', 'ollama/qwen3:4b'],
        afterIds: ['claude-agent/opus'],
        defaultModel: 'claude-agent/opus',
        defaultVariant: 'high',
        projectModel: 'claude-agent/opus',
        projectVariant: 'high',
      },
    );
  });
});
