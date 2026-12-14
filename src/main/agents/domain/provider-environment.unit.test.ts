import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { itParam } from '#test-support/it-param.ts';
import { assertApiKeyProvider, buildApiKey, buildProviderEnvironment, buildProviderKeyConfig } from './provider-environment.ts';

describe('buildProviderEnvironment', () => {
  itParam<{
    label: string;
    vertex: { projectId: string; location: string };
    apiKeys: Record<string, string>;
    claudeExecutable: string | null;
    areFreeModelsEnabled: boolean;
    disabledProviderIds: string[];
    expected: Record<string, string>;
  }>(
    'sets ${value.label}',
    [
      {
        label: 'nothing without a project, a key or Claude Code',
        vertex: { projectId: '', location: 'global' },
        apiKeys: {},
        claudeExecutable: null,
        areFreeModelsEnabled: true,
        disabledProviderIds: [],
        expected: {},
      },
      {
        label: 'the Vertex project and region',
        vertex: { projectId: 'acme-ai', location: 'europe-west1' },
        apiKeys: {},
        claudeExecutable: null,
        areFreeModelsEnabled: true,
        disabledProviderIds: [],
        expected: { GOOGLE_VERTEX_PROJECT: 'acme-ai', GOOGLE_VERTEX_LOCATION: 'europe-west1' },
      },
      {
        label: 'each saved key under the variable of its provider, except the Claude API key that Claude Code would bill',
        vertex: { projectId: '', location: 'global' },
        apiKeys: { anthropic: 'anthropic-key', openrouter: 'openrouter-key', unknown: 'ignored-key' },
        claudeExecutable: null,
        areFreeModelsEnabled: true,
        disabledProviderIds: [],
        expected: { OPENROUTER_API_KEY: 'openrouter-key' },
      },
      {
        label: 'the path of Claude Code for the Claude Agent provider',
        vertex: { projectId: '', location: 'global' },
        apiKeys: {},
        claudeExecutable: '/Users/demo/.local/bin/claude',
        areFreeModelsEnabled: true,
        disabledProviderIds: [],
        expected: { OPENCODE_CLAUDE_PATH: '/Users/demo/.local/bin/claude' },
      },
      {
        label: 'the switch that hides the free models of OpenCode once they are turned off',
        vertex: { projectId: '', location: 'global' },
        apiKeys: {},
        claudeExecutable: null,
        areFreeModelsEnabled: false,
        disabledProviderIds: [],
        expected: { OPENCODE_DISABLE_FREE_MODELS: '1' },
      },
      {
        label: 'neither the key nor the Vertex project of a provider turned off',
        vertex: { projectId: 'acme-ai', location: 'europe-west1' },
        apiKeys: { openrouter: 'openrouter-key', mistral: 'mistral-key' },
        claudeExecutable: null,
        areFreeModelsEnabled: true,
        disabledProviderIds: ['google-vertex', 'openrouter'],
        expected: { MISTRAL_API_KEY: 'mistral-key' },
      },
    ],
    ({ vertex, apiKeys, claudeExecutable, areFreeModelsEnabled, disabledProviderIds, expected }) => {
      const environment = buildProviderEnvironment({ vertex, apiKeys, claudeExecutable, areFreeModelsEnabled, disabledProviderIds });

      assert.deepEqual(environment, expected);
    },
  );
});

describe('buildProviderKeyConfig', () => {
  it('gives the saved Claude API key to the anthropic provider of OpenCode only', () => {
    const config = buildProviderKeyConfig({ anthropic: 'anthropic-key', openrouter: 'openrouter-key' });

    assert.deepEqual(config, { anthropic: { settings: { apiKey: 'anthropic-key' } } });
  });
});

describe('buildApiKey', () => {
  it('trims the key copied with its line break', () => {
    const key = buildApiKey('  sk-ant-api03-abcdefghijklmnop\n');

    assert.equal(key, 'sk-ant-api03-abcdefghijklmnop');
  });

  itParam(
    'refuses ${value.label}',
    [
      { label: 'an empty clipboard', clipboardText: '' },
      { label: 'a sentence', clipboardText: 'this is not an API key at all' },
      { label: 'a text too short to be a key', clipboardText: 'short' },
    ],
    ({ clipboardText }) => {
      const act = () => buildApiKey(clipboardText);

      assert.throws(
        act,
        (error: unknown) =>
          error instanceof UserFacingError && error.text.key === 'The clipboard does not hold an API key. Copy the key, then try again.',
      );
    },
  );
});

describe('assertApiKeyProvider', () => {
  itParam(
    '${value.label}',
    [
      { label: 'accepts a provider that gives keys', providerId: 'anthropic', isAccepted: true },
      { label: 'refuses a provider that signs in with a browser', providerId: 'openai', isAccepted: false },
    ],
    ({ providerId, isAccepted }) => {
      const act = () => assertApiKeyProvider(providerId);

      if (isAccepted) assert.doesNotThrow(act);
      else assert.throws(act, /does not store keys/);
    },
  );
});
