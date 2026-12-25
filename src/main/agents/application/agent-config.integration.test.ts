import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createMemory } from '#main/memories/application/manage-memories.ts';
import { createMemoryFileStore } from '#main/memories/infrastructure/memory-file-store.ts';
import { createSystemGateway } from '#main/shared/infrastructure/system.ts';
import { createTestModelCatalogStore, createTestSettings } from '#test-support/fakes.ts';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createAgentInstructionsFile } from '../infrastructure/agent-instructions-file.ts';
import {
  type AgentConfigDependencies,
  buildModelListConfigContent,
  buildProjectConfigContent,
  buildSharedConfigContent,
} from './agent-config.ts';

describe('buildModelListConfigContent', () => {
  it('denies the providers turned off, and leaves a running Ollama out while it is off', async () => {
    const settings = createTestSettings(createTemporaryDirectory());
    settings.saveDisabledProviderIds(['ollama', 'mistral']);
    const dependencies = {
      settings,
      localModels: {
        baseUrl: 'http://127.0.0.1:11434',
        isRunning: async () => true,
        listModels: async () => [generateOllamaModel({ name: 'qwen3:4b' })],
      },
    };

    const config = JSON.parse(await buildModelListConfigContent(dependencies));

    assert.deepEqual(config, {
      policies: [
        { action: 'provider.use', resource: 'ollama', effect: 'deny' },
        { action: 'websearch.use', resource: 'ollama', effect: 'deny' },
        { action: 'provider.use', resource: 'mistral', effect: 'deny' },
        { action: 'websearch.use', resource: 'mistral', effect: 'deny' },
      ],
    });
  });
});

describe('devaim-owned memory sharing in agent instructions', () => {
  it('points projects in different repositories and with different models to the same devaim MEMORY.md', async () => {
    const root = createTemporaryDirectory();
    const memoriesDirectory = path.join(root, 'user-data', 'memories');
    const memoryFiles = createMemoryFileStore({ directory: () => memoriesDirectory });
    createMemory({ memoryFiles }, { name: 'coding-style', type: 'feedback', description: 'Keep diffs focused', body: 'Details.' });
    const settings = createTestSettings(root, { shareMemoriesWithAgents: true });
    const [defaultRepo] = settings.fetch().repositories;
    assert.ok(defaultRepo);
    settings.saveRepositories(
      [
        defaultRepo,
        {
          id: 'repo-2',
          path: path.join(root, 'second-repo'),
          worktreeDir: path.join(root, 'wt2'),
          baseBranch: 'main',
          setupCommand: '',
        },
      ],
      defaultRepo.id,
    );
    const instructionsPath = path.join(root, 'user-data', 'agent-instructions.md');
    const dependencies: AgentConfigDependencies = {
      settings,
      opencode: { fetchMcpServers: async () => ({}) } as unknown as AgentConfigDependencies['opencode'],
      claude: { readMcpServers: () => ({}) },
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: {
        baseUrl: '',
        isRunning: async () => false,
        listModels: async () => [],
      } as unknown as AgentConfigDependencies['localModels'],
      agentInstructions: createAgentInstructionsFile(() => instructionsPath),
      memoryFiles,
      system: createSystemGateway(),
      agentEventPluginUrl: 'file:///plugin.js',
    };

    const openaiProject = generateProject({ repositoryId: defaultRepo.id, model: 'openai/gpt-5' });
    const geminiProject = generateProject({ repositoryId: 'repo-2', model: 'google/gemini-2.5-pro' });

    const firstConfig = JSON.parse(await buildProjectConfigContent(dependencies, openaiProject, { hasAgentEvents: false }));
    const secondConfig = JSON.parse(await buildProjectConfigContent(dependencies, geminiProject, { hasAgentEvents: false }));
    const sharedConfig = JSON.parse(await buildSharedConfigContent(dependencies));

    assert.deepEqual(firstConfig.instructions, [instructionsPath]);
    assert.deepEqual(secondConfig.instructions, [instructionsPath]);
    assert.deepEqual(sharedConfig.instructions, [instructionsPath]);
    const instructions = fs.readFileSync(instructionsPath, 'utf8');
    assert.match(instructions, new RegExp(memoryFiles.indexPath().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  });
});
