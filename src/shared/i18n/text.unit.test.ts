import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { isText, joinTexts, rawText, text } from './text.ts';

describe('text', () => {
  it('only takes the keys of the English locale', () => {
    // @ts-expect-error
    const translatableText = text('errors.unknownProblem');

    assert.deepEqual(translatableText, { key: 'errors.unknownProblem', params: {} });
  });
});

describe('isText', () => {
  itParam<{ label: string; value: unknown; expected: boolean }>(
    'tells ${value.label}',
    [
      { label: 'a translatable text', value: text('common.cancel'), expected: true },
      { label: 'a raw text', value: rawText('Sprint'), expected: true },
      { label: 'a list of texts', value: joinTexts(['a', 'b'], ', '), expected: true },
      { label: 'a string apart', value: 'common.cancel', expected: false },
      { label: 'a number apart', value: 3, expected: false },
      { label: 'null apart', value: null, expected: false },
      { label: 'another object apart', value: { name: 'Sprint' }, expected: false },
    ],
    ({ value, expected }) => {
      const isTextValue = isText(value);

      assert.equal(isTextValue, expected);
    },
  );
});
