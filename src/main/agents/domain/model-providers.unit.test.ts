import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildModelProviders } from './model-providers.ts';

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
      { providerId: 'google-vertex', connection: 'Google Cloud' },
      { providerId: 'openai', connection: 'Signed in' },
      { providerId: 'anthropic', connection: 'API key' },
      { providerId: 'google', connection: 'Environment variable' },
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
      hint: 'Claude Pro, Max or Ultra through your Claude Code login. The usage of the agents counts against your Claude plan.',
      keyPageUrl: null,
      connection: 'Signed in',
      canLogOut: true,
    });
  });

  it('points the Claude API to the Claude subscription for the Pro, Max and Ultra plans', () => {
    const providers = buildModelProviders(CONNECTED_STATE);

    assert.equal(
      providers.find((provider) => provider.id === 'anthropic')?.hint,
      'Pay as you go with an API key. For a Claude Pro, Max or Ultra plan, use Claude subscription instead.',
    );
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
      hint: '',
      keyPageUrl: null,
      connection: 'API key',
      canLogOut: true,
    });
  });
});
