import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type Language, type TranslationParams, translate } from './translate.ts';

describe('translate', () => {
  it('fills the placeholders of the French text, with non-breaking spaces', () => {
    const translation = translate('fr', 'Delete the project "{title}"?', { title: 'Demo' });

    assert.equal(translation, 'Supprimer le projet « Demo » ?');
  });

  itParam<{ label: string; language: Language; text: string; params: TranslationParams; expected: string }>(
    'fills the English text ${value.label}',
    [
      {
        label: 'when no French text exists',
        language: 'fr',
        text: 'Text without translation {name}',
        params: { name: 'x' },
        expected: 'Text without translation x',
      },
      { label: 'in English', language: 'en', text: 'Updated {time}', params: { time: 'just now' }, expected: 'Updated just now' },
    ],
    ({ language, text, params, expected }) => {
      const translation = translate(language, text, params);

      assert.equal(translation, expected);
    },
  );
});
