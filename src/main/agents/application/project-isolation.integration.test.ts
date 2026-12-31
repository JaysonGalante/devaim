import assert from 'node:assert/strict';
import path from 'node:path';
import { describe } from 'node:test';
import type { Project } from '#shared/contract';
import { createTestSettings, createTestSystem } from '#test-support/fakes.ts';
import { generateModelInfo } from '#test-support/generators/model-list.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { OPENCODE_PROGRAMS, type OpencodeHome, createOpencodeHome, writeMcpConfig } from '#test-support/opencode-home.ts';
import { shipTodoTool } from '#test-support/opencode-plugins.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createFeaturePlanInstructionsFile } from '../infrastructure/agent-instructions-file.ts';
import { prepareAgentSession } from './agent-launch.ts';

const MODELS = [
  generateModelInfo({ id: 'anthropic/claude-opus-5-5', providerId: 'anthropic', variants: ['high', 'max'] }),
  generateModelInfo({ id: 'openai/gpt-5', providerId: 'openai', variants: ['low', 'high'] }),
];

// Another config than the one of the first calls: devaim replaces the helper server for it.
const OLLAMA_CONFIG = JSON.stringify({ providers: { ollama: { models: {} } } });

describe('two projects on the helper server', () => {
  itParam(
    'keep their own config, MCP servers, session folder and model, before and after a new helper, on ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const home = createOpencodeHome(binaryPath);
      writeMcpConfig(home.configDirectory, ['shared']);
      const acme = createProject(['acme-docs'], {
        model: 'anthropic/claude-opus-5-5',
        variant: 'max',
        disabledConnectors: ['mcp:opencode:shared'],
      });
      const beta = createProject(['beta-docs'], {
        model: 'openai/gpt-5',
        variant: 'low',
        disabledConnectors: ['mcp:opencode:beta-docs'],
      });

      const before = await prepareTogether(home, [acme, beta]);
      await home.opencode.listModels(OLLAMA_CONFIG);
      const after = await prepareTogether(home, [acme, beta]);

      const expected = [
        {
          model: 'anthropic/claude-opus-5-5#max',
          isMcpServerOn: { shared: false, 'acme-docs': true },
          sessionFolder: acme.worktreePath,
          sessionModel: { providerID: 'anthropic', id: 'claude-opus-5-5', variant: 'max' },
        },
        {
          model: 'openai/gpt-5#low',
          isMcpServerOn: { shared: true, 'beta-docs': false },
          sessionFolder: beta.worktreePath,
          sessionModel: { providerID: 'openai', id: 'gpt-5', variant: 'low' },
        },
      ];
      assert.deepEqual({ before, after }, { before: expected, after: expected });
    },
    { timeout: 60_000 },
  );
});

function createProject(serverNames: string[], overrides: Partial<Project>): Project {
  const worktreePath = createTemporaryDirectory();
  writeMcpConfig(worktreePath, serverNames);
  return generateProject({ worktreePath, ...overrides });
}

// Prepares the agents of the projects at the same time, then reads what each one gets.
async function prepareTogether({ opencode, startAgentServer }: OpencodeHome, projects: Project[]) {
  const directory = createTemporaryDirectory();
  const dependencies = {
    featurePlanInstructions: createFeaturePlanInstructionsFile(() => path.join(directory, 'feature-plan-instructions')),
    opencode,
    settings: createTestSettings(directory),
    claude: { readMcpServers: () => ({}) },
    localModels: { isRunning: async () => false },
    agentInstructions: { write: () => null },
    memoryFiles: { indexPath: () => path.join(directory, 'MEMORY.md') },
    system: createTestSystem({ isCommandInstalled: () => false }),
    todoTool: shipTodoTool(path.join(createTemporaryDirectory(), 'devaim-todo')),
  } as unknown as Parameters<typeof prepareAgentSession>[0];
  const sessions = await Promise.all(projects.map((project) => prepareAgentSession(dependencies, project, MODELS)));
  const agent = await startAgentServer();
  return Promise.all(
    sessions.map(async ({ sessionId, configContent }) => {
      const config = JSON.parse(configContent) as {
        model: string;
        mcp: { servers: Record<string, { disabled: boolean }> };
      };
      const session = await agent.session.get({ sessionID: sessionId });
      return {
        model: config.model,
        isMcpServerOn: Object.fromEntries(Object.entries(config.mcp.servers).map(([name, { disabled }]) => [name, !disabled])),
        sessionFolder: session.location.directory,
        sessionModel: session.model,
      };
    }),
  );
}
