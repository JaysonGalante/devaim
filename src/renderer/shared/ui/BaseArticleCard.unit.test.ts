import { screen, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { h } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseArticleCard from './BaseArticleCard.vue';
import BaseButton from './BaseButton.vue';
import BasePill from './BasePill.vue';

describe('BaseArticleCard', () => {
  it('is an article named by its title, a heading that holds a pill, with its buttons grouped on the right and its content under, in the window language', () => {
    renderComponent(
      BaseArticleCard,
      {
        props: { isNamedByTitle: true },
        slots: {
          title: () => ['devaim', h(BasePill, { label: text('settings.repositories.default'), tone: 'accent' })],
          buttons: () => [
            h(BaseButton, { label: text('settings.repositories.edit') }),
            h(BaseButton, { label: text('settings.repositories.remove') }),
          ],
          default: () => h('p', '/git/devaim'),
        },
      },
      { language: 'fr' },
    );

    const article = screen.getByRole('article', { name: 'devaim Par défaut' });
    const heading = within(article).getByRole('heading', { level: 3, name: 'devaim Par défaut' });
    const buttons = within(article).getAllByRole('button');
    const group = buttons[0]?.parentElement;

    expect({
      isNamedByHeading: article.getAttribute('aria-labelledby') === heading.id && heading.id !== '',
      buttons: buttons.map((button) => button.textContent),
      // In one group of their own, in the header next to the heading.
      areButtonsGrouped:
        buttons.every((button) => button.parentElement === group) &&
        group !== heading.parentElement &&
        group?.parentElement === heading.parentElement,
      content: within(article).getByText('/git/devaim').tagName,
    }).toEqual({ isNamedByHeading: true, buttons: ['Modifier', 'Retirer'], areButtonsGrouped: true, content: 'P' });
  });

  it('is an article with no name, its title only a heading, unless named by it', () => {
    renderComponent(BaseArticleCard, {
      props: { title: text('settings.repositories.add') },
      slots: { default: () => h('p', 'The form') },
    });

    const article = screen.getByRole('article');
    const heading = screen.getByRole('heading', { level: 3 });

    expect({
      name: article.getAttribute('aria-labelledby'),
      heading: { text: heading.textContent, hasId: heading.hasAttribute('id') },
      buttons: screen.queryAllByRole('button'),
    }).toEqual({ name: null, heading: { text: 'Add repository', hasId: false }, buttons: [] });
  });

  it('has no header, and no name, when its title is empty', () => {
    renderComponent(BaseArticleCard, { props: { title: '', isNamedByTitle: true }, slots: { default: () => h('p', 'The form') } });

    expect({ heading: screen.queryByRole('heading'), name: screen.getByRole('article').getAttribute('aria-labelledby') }).toEqual({
      heading: null,
      name: null,
    });
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseArticleCard, {
      props: { title: 'devaim', isNamedByTitle: true },
      slots: { buttons: () => h(BaseButton, { label: text('settings.repositories.edit') }), default: () => h('p', '/git/devaim') },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
