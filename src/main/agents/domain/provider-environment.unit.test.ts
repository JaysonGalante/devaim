import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { UserFacingError } from '../../../shared/errors.ts';
import { assertApiKeyProvider, buildApiKey, buildProviderEnvironment } from './provider-environment.ts';

describe('buildProviderEnvironment', () => {
  itParam<{
    label: string;
    vertex: { projectId: string; location: string };
    apiKeys: Record<string, string>;
    expected: Record<string, string>;
  }>(
    'sets ${value.label}',
    [
      { label: 'nothing without a project or a key', vertex: { projectId: '', location: 'global' }, apiKeys: {}, expected: {} },
      {
        label: 'the Vertex project and region',
        vertex: { projectId: 'acme-ai', location: 'europe-west1' },
        apiKeys: {},
        expected: { GOOGLE_VERTEX_PROJECT: 'acme-ai', GOOGLE_VERTEX_LOCATION: 'europe-west1' },
      },
      {
        label: 'each saved key under the variable of its provider',
        vertex: { projectId: '', location: 'global' },
        apiKeys: { anthropic: 'anthropic-key', openrouter: 'openrouter-key', unknown: 'ignored-key' },
        expected: { ANTHROPIC_API_KEY: 'anthropic-key', OPENROUTER_API_KEY: 'openrouter-key' },
      },
    ],
    ({ vertex, apiKeys, expected }) => {
      const environment = buildProviderEnvironment({ vertex, apiKeys });

      assert.deepEqual(environment, expected);
    },
  );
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
