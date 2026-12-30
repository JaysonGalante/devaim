import { screen, within } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, useTemplateRef } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseArticleCard from './BaseArticleCard.vue';
import BaseButton from '../actions/BaseButton.vue';
import BasePill from '../messages/BasePill.vue';
import BaseSwitch from '../forms/BaseSwitch.vue';
import type { TitleHandle } from './layouts.ts';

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

  it('draws what follows its title in its header, one by one, before its grouped buttons', () => {
    renderComponent(BaseArticleCard, {
      props: { title: 'ChatGPT' },
      slots: {
        actions: () => [h('span', { class: 'muted' }, 'OpenAI'), h(BaseSwitch, { label: 'Use ChatGPT', isAlone: true, modelValue: true })],
        buttons: () => h(BaseButton, { label: text('settings.providers.disconnect') }),
        default: () => h('p', 'Signed in'),
      },
    });

    const heading = screen.getByRole('heading', { level: 3, name: 'ChatGPT' });
    const header = heading.parentElement;

    expect({
      header: [...(header?.children ?? [])].map((child) => child.tagName),
      // What follows the title is in the header itself, not grouped with the buttons.
      isSwitchInHeader: screen.getByRole('switch', { name: 'Use ChatGPT' }).parentElement === header,
      isButtonGrouped: screen.getByRole('button', { name: 'Disconnect' }).parentElement?.parentElement === header,
    }).toEqual({ header: ['H3', 'SPAN', 'INPUT', 'DIV'], isSwitchInHeader: true, isButtonGrouped: true });
  });

  it.each([
    { isTitleFocusable: true, isFocused: true },
    { isTitleFocusable: false, isFocused: false },
  ])(
    'gives the focus to its title through its template ref only when the title can take it: $isTitleFocusable',
    async ({ isTitleFocusable, isFocused }) => {
      const Screen = defineComponent(() => {
        const card = useTemplateRef<TitleHandle>('card');
        return () => [
          h(
            BaseArticleCard,
            { ref: 'card', title: text('domain.providers.claudeAgent.label'), isTitleFocusable },
            { default: () => h('p', 'Max') },
          ),
          h('button', { type: 'button', onClick: () => card.value?.focusTitle() }, 'Focus'),
        ];
      });
      renderComponent(Screen);

      await userEvent.click(screen.getByRole('button', { name: 'Focus' }));

      expect(document.activeElement === screen.getByRole('heading', { level: 3, name: 'Claude Code (via OpenCode)' })).toBe(isFocused);
    },
  );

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
