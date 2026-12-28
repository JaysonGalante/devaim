import { languages } from '@codemirror/language-data';
import { describe, expect, it } from 'vitest';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import LanguageDot from './LanguageDot.vue';
import { LANGUAGE_COLORS } from './language-colors.ts';

const OWN_LANGUAGES = ['Angular', 'Terraform'];

describe('LanguageDot', () => {
  it.each([
    { language: 'TypeScript', color: '#3178c6' },
    { language: 'Vue', color: '#41b883' },
    { language: 'Terraform', color: '#844fba' },
    { language: 'Pig', color: 'var(--text-muted)' },
  ])('has the color of $language, or grey without one', ({ language, color }) => {
    const { container } = renderComponent(LanguageDot, { props: { language } });

    expect(container.querySelector<HTMLElement>('.language-dot')?.style.backgroundColor).toBe(color);
  });

  it('says nothing to a screen reader: the name beside it does', async () => {
    const { container } = renderComponent({ components: { LanguageDot }, template: '<p><LanguageDot language="Go" /> Go</p>' });

    expect({
      isHidden: container.querySelector('.language-dot')?.getAttribute('aria-hidden'),
      issues: await listAxeViolations(container),
    }).toEqual({ isHidden: 'true', issues: [] });
  });
});

describe('the colors of the languages', () => {
  it('are for languages that devaim finds, by their names', () => {
    const names = [...OWN_LANGUAGES, ...languages.map(({ name }) => name)];

    expect(Object.keys(LANGUAGE_COLORS).filter((name) => !names.includes(name))).toEqual([]);
  });

  it('are written as the browser reads them', () => {
    expect(Object.values(LANGUAGE_COLORS).filter((color) => !/^#[\da-f]{6}$/.test(color ?? ''))).toEqual([]);
  });
});
