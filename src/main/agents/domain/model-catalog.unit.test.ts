import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseModelCatalog } from './model-catalog.ts';

describe('parseModelCatalog', () => {
  it('reads each model with its variants, ignoring color codes', () => {
    const output = [
      '\u001b[0manthropic/claude-opus-5-5',
      '{\n  "name": "Claude Opus 5.5",\n  "providerID": "anthropic",\n  "variants": {\n    "high": {},\n    "max": {}\n  }\n}',
      'openrouter/openai/gpt-x',
      '{\n  "name": "GPT X"\n}',
      '',
    ].join('\n');

    const models = parseModelCatalog(output);

    assert.deepEqual(models, [
      { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5', providerId: 'anthropic', variants: ['high', 'max'] },
      { id: 'openrouter/openai/gpt-x', name: 'GPT X', providerId: 'openrouter', variants: [] },
    ]);
  });
});
