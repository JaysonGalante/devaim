import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildModelProviders } from './model-providers.ts';

describe('buildModelProviders', () => {
  const credentials = { anthropic: { type: 'oauth' }, openai: { type: 'api' }, mistralai: { type: 'api' } };
  const catalog = { google: { env: ['GEMINI_API_KEY'] }, mistralai: { name: 'Mistral (custom)' } };

  itParam(
    'shows ${value.providerId} as ${value.connection}',
    [
      { providerId: 'anthropic', connection: 'Signed in' },
      { providerId: 'openai', connection: 'API key' },
      { providerId: 'google', connection: 'Environment variable' },
      { providerId: 'deepseek', connection: null },
    ],
    ({ providerId, connection }) => {
      const providers = buildModelProviders({ credentials, catalog, environment: { GEMINI_API_KEY: 'x' } });

      assert.equal(providers.find((provider) => provider.id === providerId)?.connection, connection);
    },
  );

  it('lists the other connected providers last, with their catalog name', () => {
    const providers = buildModelProviders({ credentials, catalog, environment: {} });

    assert.equal(providers.at(-1)?.label, 'Mistral (custom)');
  });
});
