import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { buildConnectors } from './connectors.ts';
import { buildLocalProviderConfig } from './local-models.ts';
import { buildOpencodeConfig } from './opencode-config.ts';

describe('buildOpencodeConfig', () => {
  it('sets the model and the effort on both agents, and adds instructions and local providers', () => {
    const providerConfig = buildLocalProviderConfig([generateOllamaModel()], 'http://127.0.0.1:11434');

    const config = buildOpencodeConfig({
      model: 'anthropic/claude-opus-5-5',
      variant: 'high',
      instructionsPath: '/tmp/instructions.md',
      providerConfig,
    });

    assert.deepEqual(config, {
      ...providerConfig,
      model: 'anthropic/claude-opus-5-5',
      agent: {
        build: { model: 'anthropic/claude-opus-5-5', variant: 'high' },
        plan: { model: 'anthropic/claude-opus-5-5', variant: 'high' },
      },
      instructions: ['/tmp/instructions.md'],
    });
  });

  it('loads the given plugins', () => {
    const config = buildOpencodeConfig({ model: null, variant: 'high', pluginUrls: ['file:///plugins/devaim-agent-events.js'] });

    assert.deepEqual(config, { plugin: ['file:///plugins/devaim-agent-events.js'] });
  });

  it('leaves everything to OpenCode when nothing is chosen', () => {
    const config = buildOpencodeConfig({ model: null, variant: 'high' });

    assert.deepEqual(config, {});
  });

  it('turns disabled MCP servers off and denies disabled command-line tools', () => {
    const connectors = buildConnectors({
      opencodeServers: {},
      claudeServers: { trello: { command: 'npx', args: ['-y', 'trello-mcp'], env: { TRELLO_TOKEN: 'secret' } } },
      isCommandInstalled: (command) => command === 'gh',
      disabledIds: ['mcp:claude:trello', 'cli:gh'],
    });

    const config = buildOpencodeConfig({ connectors });

    assert.deepEqual(config.mcp, {
      trello: { type: 'local', command: ['npx', '-y', 'trello-mcp'], environment: { TRELLO_TOKEN: 'secret' }, enabled: false },
    });
    assert.deepEqual(config.permission, { bash: { gh: 'deny', 'gh *': 'deny' } });
  });
});
