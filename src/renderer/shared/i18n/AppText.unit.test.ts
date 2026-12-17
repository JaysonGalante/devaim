import { render, screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import type { Language } from '#shared/i18n/languages.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';
import AppText from './AppText.vue';
import { createI18n } from './text-renderer.ts';

describe('AppText', () => {
  it.each<{ language: Language; expected: string }>([
    { language: 'en', expected: 'Details of Login fails' },
    { language: 'fr', expected: 'Détails de Login fails' },
  ])('shows a text in the $language window language, with its params', ({ language, expected }) => {
    const content = text('bug.dashboard.detailsLabel', { title: rawText('Login fails') });

    renderAppText(content, language);

    expect(screen.getByText(expected)).toBeDefined();
  });

  it.each<{ label: string; content: Text | string }>([
    { label: 'a string', content: 'common.cancel' },
    { label: 'a raw text', content: rawText('common.cancel') },
  ])('shows $label as it is, never as a key to translate', ({ content }) => {
    renderAppText(content, 'fr');

    expect(screen.getByText('common.cancel')).toBeDefined();
  });

  it('shows its new text when the text changes', async () => {
    const view = renderAppText(text('common.cancel'), 'en');

    await view.rerender({ text: text('common.close') });

    expect(screen.getByText('Close')).toBeDefined();
    expect(screen.queryByText('Cancel')).toBeNull();
  });
});

function renderAppText(content: Text | string, language: Language) {
  return render(AppText, { props: { text: content }, global: { plugins: [createI18n(language)] } });
}
