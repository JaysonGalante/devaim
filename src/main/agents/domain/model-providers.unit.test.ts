import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildModelProviders, findProviderLabel } from './model-providers.ts';

const CONNECTED_STATE: Parameters<typeof buildModelProviders>[0] = {
  accounts: [
    { id: 'openai', name: 'OpenAI', connections: [{ type: 'credential', id: 'cred_chatgpt', method: 'oauth' }] },
    { id: 'mistralai', name: 'Mistral (custom)', connections: [{ type: 'credential', id: 'cred_mistral', method: 'key' }] },
    { id: 'google', name: 'Google', connections: [{ type: 'env', name: 'GEMINI_API_KEY' }] },
  ],
  savedKeyProviderIds: ['anthropic'],
  isVertexConnected: true,
};

describe('buildModelProviders', () => {
  itParam(
    'shows ${value.providerId} as ${value.connection}',
    [
      { providerId: 'google-vertex', connection: 'domain.providers.connection.googleCloud' },
      { providerId: 'openai', connection: 'domain.providers.connection.signedIn' },
      { providerId: 'anthropic', connection: 'domain.providers.connection.apiKey' },
      { providerId: 'google', connection: 'domain.providers.connection.environmentVariable' },
      { providerId: 'deepseek', connection: null },
    ],
    ({ providerId, connection }) => {
      const providers = buildModelProviders(CONNECTED_STATE);

      assert.equal(providers.find((provider) => provider.id === providerId)?.connection, connection);
    },
  );

  it('lists Vertex AI first, and never offers to disconnect it', () => {
    const providers = buildModelProviders(CONNECTED_STATE);

    assert.deepEqual(providers[0], { ...providers[0], id: 'google-vertex', connectMethod: 'google-cloud', canLogOut: false });
  });

  it('offers the Claude subscription through Claude Code right before the Claude API, signed in once OpenCode holds the login', () => {
    const providers = buildModelProviders({
      ...CONNECTED_STATE,
      accounts: [
        { id: 'claude-agent', name: 'Claude Agent', connections: [{ type: 'credential', id: 'cred_claude', method: 'external' }] },
      ],
    });

    const claudeApiIndex = providers.findIndex((provider) => provider.id === 'anthropic');

    assert.deepEqual(providers[claudeApiIndex - 1], {
      id: 'claude-agent',
      label: 'Claude subscription',
      company: 'Anthropic',
      connectMethod: 'claude-code',
      hint: 'domain.providers.claudeAgent.hint',
      keyPageUrl: null,
      connection: 'domain.providers.connection.signedIn',
      canLogOut: true,
    });
  });

  it('points the Claude API to the Claude subscription for the Pro, Max and Ultra plans', () => {
    const providers = buildModelProviders(CONNECTED_STATE);

    assert.equal(providers.find((provider) => provider.id === 'anthropic')?.hint, 'domain.providers.anthropic.hint');
  });

  it('offers a key page to every provider that only gives keys', () => {
    const providers = buildModelProviders({ ...CONNECTED_STATE, isVertexConnected: false });

    const keyPageUrls = providers.filter((provider) => provider.connectMethod === 'api-key').map((provider) => provider.keyPageUrl);

    assert.equal(
      keyPageUrls.every((url) => url?.startsWith('https://')),
      true,
    );
  });

  it('lists the other providers signed in to OpenCode last, with their OpenCode name', () => {
    const providers = buildModelProviders(CONNECTED_STATE);

    assert.deepEqual(providers.at(-1), {
      id: 'mistralai',
      label: 'Mistral (custom)',
      company: '',
      connectMethod: 'browser-sign-in',
      hint: null,
      keyPageUrl: null,
      connection: 'domain.providers.connection.apiKey',
      canLogOut: true,
    });
  });
});

describe('findProviderLabel', () => {
  itParam(
    'names ${value.providerId} ${value.label}',
    [
      { label: 'with a translated label', providerId: 'claude-agent', expected: { key: 'domain.providers.claudeAgent.label', params: {} } },
      { label: 'with its brand', providerId: 'anthropic', expected: { key: 'domain.providers.brandName', params: { name: 'Claude API' } } },
      { label: 'with its brand', providerId: 'ollama', expected: { key: 'domain.providers.brandName', params: { name: 'Ollama' } } },
      { label: 'with its id', providerId: 'groq', expected: { key: 'domain.providers.brandName', params: { name: 'groq' } } },
    ],
    ({ providerId, expected }) => {
      const label = findProviderLabel(providerId);

      assert.deepEqual(label, expected);
    },
  );
});
