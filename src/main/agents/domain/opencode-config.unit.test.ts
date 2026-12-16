import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { buildConnectors } from './connectors.ts';
import { buildLocalProviders } from './local-models.ts';
import { buildOpencodeConfig } from './opencode-config.ts';

describe('buildOpencodeConfig', () => {
  it('sets the model and the effort on both agents, locks provider.use to that provider, and adds instructions and local providers', () => {
    const providers = buildLocalProviders([generateOllamaModel()], 'http://127.0.0.1:11434');

    const config = buildOpencodeConfig({
      model: 'anthropic/claude-opus-5-5',
      variant: 'high',
      instructionsPath: '/tmp/instructions.md',
      providerSelection: { providers, policies: [] },
    });

    assert.deepEqual(config, {
      providers,
      policies: [
        { action: 'provider.use', resource: '*', effect: 'deny' },
        { action: 'provider.use', resource: 'anthropic', effect: 'allow' },
      ],
      model: 'anthropic/claude-opus-5-5#high',
      agents: {
        build: { model: 'anthropic/claude-opus-5-5#high' },
        plan: { model: 'anthropic/claude-opus-5-5#high' },
      },
      instructions: ['/tmp/instructions.md'],
    });
  });

  it('keeps disabled-provider deny policies after the model provider lock so turned-off providers stay denied', () => {
    const disabledPolicies = [
      { action: 'provider.use', resource: 'ollama', effect: 'deny' } as const,
      { action: 'websearch.use', resource: 'ollama', effect: 'deny' } as const,
    ];

    const config = buildOpencodeConfig({
      model: 'claude-agent/opus',
      variant: 'high',
      providerSelection: { providers: {}, policies: disabledPolicies },
    });

    assert.deepEqual(config.policies, [
      { action: 'provider.use', resource: '*', effect: 'deny' },
      { action: 'provider.use', resource: 'claude-agent', effect: 'allow' },
      ...disabledPolicies,
    ]);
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

  it('omits #default when the variant is default', () => {
    const config = buildOpencodeConfig({ model: 'claude-agent/opus', variant: 'default' });

    assert.equal(config.model, 'claude-agent/opus');
    assert.deepEqual(config.agents, {
      build: { model: 'claude-agent/opus' },
      plan: { model: 'claude-agent/opus' },
    });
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
