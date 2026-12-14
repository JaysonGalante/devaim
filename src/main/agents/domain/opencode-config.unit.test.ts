import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { buildConnectors } from './connectors.ts';
import { buildLocalProviders } from './local-models.ts';
import { buildOpencodeConfig } from './opencode-config.ts';

describe('buildOpencodeConfig', () => {
  it('sets the model and the effort on both agents, and adds instructions and local providers', () => {
    const providers = buildLocalProviders([generateOllamaModel()], 'http://127.0.0.1:11434');

    const config = buildOpencodeConfig({
      model: 'anthropic/claude-opus-5-5',
      variant: 'high',
      instructionsPath: '/tmp/instructions.md',
      providerSelection: { providers, policies: [] },
    });

    assert.deepEqual(config, {
      providers,
      model: 'anthropic/claude-opus-5-5',
      agents: {
        build: { model: 'anthropic/claude-opus-5-5#high' },
        plan: { model: 'anthropic/claude-opus-5-5#high' },
      },
      instructions: ['/tmp/instructions.md'],
    });
  });

  it('passes the policies of the provider selection, which OpenCode 2 honours from the inline config', () => {
    const policies = [{ action: 'provider.use', resource: 'opencode', effect: 'deny' } as const];

    const config = buildOpencodeConfig({ providerSelection: { providers: {}, policies } });

    assert.deepEqual(config, { policies });
  });

  it('loads the given plugins', () => {
    const config = buildOpencodeConfig({ model: null, variant: 'high', pluginUrls: ['file:///plugins/devaim-agent-events'] });

    assert.deepEqual(config, { plugins: ['file:///plugins/devaim-agent-events'] });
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
      servers: {
        trello: { type: 'local', command: ['npx', '-y', 'trello-mcp'], environment: { TRELLO_TOKEN: 'secret' }, disabled: true },
      },
    });
    assert.deepEqual(config.permissions, [{ action: 'shell', resource: 'gh *', effect: 'deny' }]);
  });
});
