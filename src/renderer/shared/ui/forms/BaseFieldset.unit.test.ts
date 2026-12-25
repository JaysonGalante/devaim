import { screen, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { h } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseFieldset from './BaseFieldset.vue';

const THEME_CHOICES = {
  default: () => ['Dark', 'Light'].map((theme) => h('label', [h('input', { type: 'radio', name: 'theme' }), theme])),
};

describe('BaseFieldset', () => {
  it('groups its controls under its legend, described by its hint, in the window language', () => {
    renderComponent(
      BaseFieldset,
      { props: { legend: text('settings.appearance.theme'), hint: text('settings.appearance.systemHint') }, slots: THEME_CHOICES },
      { language: 'fr' },
    );

    const group = screen.getByRole('group', {
      name: 'Thème',
      description: /^«\sSystème\s» suit le mode clair ou sombre de votre ordinateur, dès qu'il change\.$/,
    });

    expect(within(group).getAllByRole('radio')).toHaveLength(2);
  });

  it('is described by nothing when it has no hint', () => {
    renderComponent(BaseFieldset, { props: { legend: text('settings.appearance.theme') }, slots: THEME_CHOICES });

    expect(screen.getByRole('group', { name: 'Theme' }).hasAttribute('aria-describedby')).toBe(false);
  });

  it.each([
    { isSpaced: true, classes: 'field-label is-spaced' },
    { isSpaced: false, classes: 'field-label' },
  ])('leaves the gap of a field under its legend only when asked: $isSpaced', ({ isSpaced, classes }) => {
    renderComponent(BaseFieldset, { props: { legend: text('settings.appearance.theme'), isSpaced }, slots: THEME_CHOICES });

    expect(screen.getByText('Theme').className).toBe(classes);
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseFieldset, {
      props: { legend: text('settings.appearance.theme'), hint: text('settings.appearance.systemHint') },
      slots: THEME_CHOICES,
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
