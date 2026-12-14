import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import en from './locales/en.json' with { type: 'json' };
import { type Language, type MessageKey, type TranslationParams, createTranslator, translate } from './translate.ts';

describe('translate', () => {
  it('fills the placeholders of the French text, with non-breaking spaces', () => {
    const translation = translate('fr', 'projects.deleteProject.confirm', { title: 'Demo' });

    assert.equal(translation, 'Supprimer le projet « Demo » ?');
  });

  itParam<{ label: string; language: Language; key: MessageKey; params: TranslationParams; expected: string }>(
    'fills the text ${value.label}',
    [
      { label: 'in English', language: 'en', key: 'bug.dashboard.updated', params: { time: 'just now' }, expected: 'Updated just now' },
      {
        label: 'in French',
        language: 'fr',
        key: 'bug.dashboard.updated',
        params: { time: 'à l’instant' },
        expected: 'Mis à jour à l’instant',
      },
    ],
    ({ language, key, params, expected }) => {
      const translation = translate(language, key, params);

      assert.equal(translation, expected);
    },
  );

  it('falls back to the English text when the French locale misses the key', () => {
    const translateWithoutFrench = createTranslator({ en, fr: {} });

    const translation = translateWithoutFrench('fr', 'bug.dashboard.updated', { time: 'just now' });

    assert.equal(translation, 'Updated just now');
  });

  it('only takes the keys of the English locale', () => {
    // @ts-expect-error
    const translation = translate('en', 'common.cancle');

    assert.equal(translation, 'common.cancle');
  });
});
