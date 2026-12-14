import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type Language, getLocale, resolveLanguage } from './languages.ts';

describe('resolveLanguage', () => {
  itParam<{ systemLocale: string; expected: Language }>(
    'speaks ${value.expected} on a system in ${value.systemLocale}',
    [
      { systemLocale: 'fr-CA', expected: 'fr' },
      { systemLocale: 'fr', expected: 'fr' },
      { systemLocale: 'en-US', expected: 'en' },
      { systemLocale: 'de-DE', expected: 'en' },
      { systemLocale: '', expected: 'en' },
    ],
    ({ systemLocale, expected }) => {
      const language = resolveLanguage(systemLocale);

      assert.equal(language, expected);
    },
  );
});

describe('getLocale', () => {
  itParam<{ language: Language; expected: string }>(
    'formats the dates of ${value.language} as ${value.expected}',
    [
      { language: 'en', expected: 'en-GB' },
      { language: 'fr', expected: 'fr-FR' },
    ],
    ({ language, expected }) => {
      const locale = getLocale(language);

      assert.equal(locale, expected);
    },
  );
});
