import { type RenderOptions, type RenderResult, render } from '@testing-library/vue';
import axe from 'axe-core';
import { createI18n } from '#renderer/shared/i18n/index.ts';
import type { Language } from '#shared/i18n/languages.ts';

export function renderComponent<Component>(
  component: Component,
  options: RenderOptions<Component> = {},
  { language = 'en' }: { language?: Language } = {},
): RenderResult {
  return render(component, {
    ...options,
    global: { ...options.global, plugins: [createI18n(language), ...(options.global?.plugins ?? [])] },
  });
}

// happy-dom has no layout: axe-core checks names, roles and ARIA, and leaves as incomplete what needs the rendered page
// (color contrast, target size, a label in its name). styles.unit.test.ts checks the contrast and target size of the tokens.
export async function listAxeViolations(container: Element): Promise<string[]> {
  const { violations } = await axe.run(container);
  return violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html).join(' | ')}`);
}
