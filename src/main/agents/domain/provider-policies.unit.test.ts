import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildProviderPolicies } from './provider-policies.ts';

describe('buildProviderPolicies', () => {
  it('denies each provider turned off, and the web search that its integration adds', () => {
    const policies = buildProviderPolicies(['claude-agent', 'ollama']);

    assert.deepEqual(policies, [
      { action: 'provider.use', resource: 'claude-agent', effect: 'deny' },
      { action: 'websearch.use', resource: 'claude-agent', effect: 'deny' },
      { action: 'provider.use', resource: 'ollama', effect: 'deny' },
      { action: 'websearch.use', resource: 'ollama', effect: 'deny' },
    ]);
  });

  it('denies nothing while every provider is on', () => {
    const policies = buildProviderPolicies([]);

    assert.deepEqual(policies, []);
  });
});
