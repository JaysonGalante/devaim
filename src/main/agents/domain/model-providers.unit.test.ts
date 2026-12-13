import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildModelProviders } from './model-providers.ts';

const CONNECTED_STATE = {
  credentials: { openai: { type: 'oauth' }, mistralai: { type: 'api' } },
  savedKeyProviderIds: ['anthropic'],
  catalog: { google: { env: ['GEMINI_API_KEY'] }, mistralai: { name: 'Mistral (custom)' } },
  environment: { GEMINI_API_KEY: 'x' },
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

  it('offers a key page to every provider that only gives keys', () => {
    const providers = buildModelProviders({ ...CONNECTED_STATE, isVertexConnected: false });

    const keyPageUrls = providers.filter((provider) => provider.connectMethod === 'api-key').map((provider) => provider.keyPageUrl);

    assert.equal(
      keyPageUrls.every((url) => url?.startsWith('https://')),
      true,
    );
  });

  it('lists the other connected providers last, with their catalog name', () => {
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
