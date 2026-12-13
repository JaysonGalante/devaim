import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assertLocalModelName, buildLocalProviderConfig } from './local-models.ts';

describe('assertLocalModelName', () => {
  it('accepts a model name with a namespace and a tag', () => {
    const act = () => assertLocalModelName('library/qwen3-coder:30b');

    assert.doesNotThrow(act);
  });

  it('refuses a model name that could break the command', () => {
    const act = () => assertLocalModelName('qwen; rm -rf /');

    assert.throws(act);
  });
});

describe('buildLocalProviderConfig', () => {
  it('adds no provider without downloaded models', () => {
    const config = buildLocalProviderConfig([], 'http://127.0.0.1:11434');

    assert.deepEqual(config, {});
  });
});
