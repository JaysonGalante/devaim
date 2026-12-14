import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import en from './en.json' with { type: 'json' };
import fr from './fr.json' with { type: 'json' };

const PLACEHOLDER = /\{(\w+)\}/g;
const PLAIN_SPACE_BEFORE_PUNCTUATION = / [?!:%]/;
const GUILLEMET_WITHOUT_NO_BREAK_SPACE = /«(?!\u00a0)|(?<!\u00a0)»/;
const NO_SPACE_BEFORE_QUESTION_OR_EXCLAMATION = /\S[?!]/;

describe('locales', () => {
  it('give the French locale exactly the keys of the English one', () => {
    const englishKeys = Object.keys(en).sort();

    const frenchKeys = Object.keys(fr).sort();

    assert.deepEqual(frenchKeys, englishKeys);
  });

  it('keep the placeholders of each English text in its French text', () => {
    const entries = Object.entries(en);

    const keysWithOtherPlaceholders = entries
      .filter(([key, english]) => listPlaceholders(english) !== listPlaceholders(readFrench(key)))
      .map(([key]) => key);

    assert.deepEqual(keysWithOtherPlaceholders, []);
  });

  it('put a no-break space, never a plain one, before ?, !, : and % in French', () => {
    const entries = Object.entries(fr);

    const keysWithPlainSpace = entries.filter(([, french]) => PLAIN_SPACE_BEFORE_PUNCTUATION.test(french)).map(([key]) => key);

    assert.deepEqual(keysWithPlainSpace, []);
  });

  it('put a no-break space inside « » in French', () => {
    const entries = Object.entries(fr);

    const keysWithOtherSpacing = entries.filter(([, french]) => GUILLEMET_WITHOUT_NO_BREAK_SPACE.test(french)).map(([key]) => key);

    assert.deepEqual(keysWithOtherSpacing, []);
  });

  it('put a space before ? and ! in French', () => {
    const entries = Object.entries(fr);

    const keysWithoutSpace = entries.filter(([, french]) => NO_SPACE_BEFORE_QUESTION_OR_EXCLAMATION.test(french)).map(([key]) => key);

    assert.deepEqual(keysWithoutSpace, []);
  });

  itParam(
    'sort the keys of the ${value.language} locale',
    [
      { language: 'English', locale: en },
      { language: 'French', locale: fr },
    ],
    ({ locale }) => {
      const keys = Object.keys(locale);

      assert.deepEqual(keys, [...keys].sort());
    },
  );
});

function readFrench(key: string): string {
  return (fr as Record<string, string>)[key] ?? '';
}

function listPlaceholders(value: string): string {
  return [...value.matchAll(PLACEHOLDER)]
    .map((match) => match[1])
    .sort()
    .join(',');
}
