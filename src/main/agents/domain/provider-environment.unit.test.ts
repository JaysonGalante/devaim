import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildProviderEnvironment } from './provider-environment.ts';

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
