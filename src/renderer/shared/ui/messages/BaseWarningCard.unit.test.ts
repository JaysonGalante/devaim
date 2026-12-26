import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { h } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseButton from '../actions/BaseButton.vue';
import BaseWarningCard from './BaseWarningCard.vue';

const MESSAGES = { title: text('dri.confluencePages.conflictTitle'), message: text('dri.confluencePages.conflictHint') };
const DISCARD = { actions: () => h(BaseButton, { label: text('dri.confluencePages.discardLocalChanges') }) };

describe('BaseWarningCard', () => {
  it('says its title, then its message, in the window language and in the warning box, over its actions', () => {
    const { container } = renderComponent(BaseWarningCard, { props: MESSAGES, slots: DISCARD }, { language: 'fr' });

    expect({
      classes: container.firstElementChild?.className,
      lines: [...container.querySelectorAll('p')].map((line) => [line.className, line.textContent]),
      last: container.firstElementChild?.lastElementChild,
    }).toEqual({
      classes: 'banner banner-inline warning-card',
      lines: [
        ['status-strong', 'Confluence a une version plus récente de cette page.'],
        ['', 'Annulez vos modifications locales pour la récupérer, puis appliquez-les à nouveau.'],
      ],
      last: screen.getByRole('button', { name: 'Annuler les modifications locales' }),
    });
  });

  it('is not announced, when it shows or when its text changes: it is no status and no live region', async () => {
    const view = renderComponent(BaseWarningCard, { props: MESSAGES });

    await view.rerender({ title: 'Another title' });

    expect({
      live: view.container.querySelectorAll('[role], [aria-live]').length,
      title: view.container.querySelector('p')?.textContent,
    }).toEqual({ live: 0, title: 'Another title' });
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseWarningCard, { props: MESSAGES, slots: DISCARD });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
