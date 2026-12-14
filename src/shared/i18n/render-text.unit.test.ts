import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import type { Language } from './languages.ts';
import en from './locales/en.json' with { type: 'json' };
import { createTextRenderer, renderEnglish } from './render-text.ts';
import { type Text, type TranslationParams, joinTexts, rawText, text } from './text.ts';

describe('createTextRenderer', () => {
  it('fills the placeholders of the French text, with non-breaking spaces', () => {
    const renderText = createTextRenderer('fr');

    const rendered = renderText(text('projects.deleteProject.confirm', { title: 'Demo' }));

    assert.equal(rendered, 'Supprimer le projet « Demo » ?');
  });

  itParam<{ label: string; language: Language; text: Text; expected: string }>(
    'renders ${value.label}',
    [
      {
        label: 'a text in English',
        language: 'en',
        text: text('bug.dashboard.updated', { time: 'just now' }),
        expected: 'Updated just now',
      },
      {
        label: 'a text in French',
        language: 'fr',
        text: text('bug.dashboard.updated', { time: 'à l’instant' }),
        expected: 'Mis à jour à l’instant',
      },
      {
        label: 'a translated param in the same language',
        language: 'fr',
        text: text('review.panel.reportTitle', { review: text('domain.reviews.functionalReview.label') }),
        expected: 'Rapport : Revue fonctionnelle',
      },
      {
        label: 'a list of texts and data, joined by its separator',
        language: 'fr',
        text: joinTexts([text('scheduling.schedule.monday'), 'Sprint', rawText('common.cancel')], ', '),
        expected: 'lundi, Sprint, common.cancel',
      },
      {
        label: 'a list in a param',
        language: 'en',
        text: text('scheduling.schedule.weekly', {
          days: joinTexts([text('scheduling.schedule.monday'), text('scheduling.schedule.wednesday')], ', '),
          time: '09:00',
        }),
        expected: 'Every Monday, Wednesday at 09:00',
      },
    ],
    ({ language, text: value, expected }) => {
      const renderText = createTextRenderer(language);

      const rendered = renderText(value);

      assert.equal(rendered, expected);
    },
  );

  it('never looks up a raw text as a key', () => {
    const renderText = createTextRenderer('fr');

    const rendered = renderText(rawText('common.cancel'));

    assert.equal(rendered, 'common.cancel');
  });

  it('falls back to the English text when the French locale misses the key', () => {
    const renderText = createTextRenderer('fr', { en, fr: {} });

    const rendered = renderText(text('bug.dashboard.updated', { time: 'just now' }));

    assert.equal(rendered, 'Updated just now');
  });

  it('writes a null param as null, as data that slipped past the types', () => {
    const renderText = createTextRenderer('en');
    const params = { time: null } as unknown as TranslationParams;

    const rendered = renderText(text('bug.dashboard.updated', params));

    assert.equal(rendered, 'Updated null');
  });

  it('keeps a placeholder that has no param', () => {
    const renderText = createTextRenderer('en');

    const rendered = renderText(text('bug.dashboard.updated'));

    assert.equal(rendered, 'Updated {time}');
  });
});

describe('renderEnglish', () => {
  it('renders the text in English', () => {
    const rendered = renderEnglish(text('domain.reviews.functionalReview.label'));

    assert.equal(rendered, 'Functional review');
  });
});
