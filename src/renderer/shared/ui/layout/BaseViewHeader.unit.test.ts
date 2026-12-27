import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, useTemplateRef } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseButton from '../actions/BaseButton.vue';
import BaseViewHeader from './BaseViewHeader.vue';
import type { TitleHandle } from './layouts.ts';

describe('BaseViewHeader', () => {
  it('shows the title of the view as its main heading, its description and its actions, in the window language', () => {
    renderComponent(
      BaseViewHeader,
      {
        props: { title: text('common.scheduledTasks'), description: text('scheduling.tasks.description') },
        slots: { actions: () => h(BaseButton, { label: text('scheduling.tasks.newTask'), variant: 'primary' }) },
      },
      { language: 'fr' },
    );

    expect({
      heading: screen.getByRole('heading', { level: 1 }).textContent,
      description: screen.getByText(/^Les tâches s'exécutent avec OpenCode/).textContent.endsWith('manquée.'),
      action: screen.getByRole('button').textContent,
    }).toEqual({ heading: 'Tâches planifiées', description: true, action: 'Nouvelle tâche' });
  });

  it.each([undefined, ''])('shows no description when it is %j', (description) => {
    renderComponent(BaseViewHeader, { props: { title: text('common.scheduledTasks'), description } });

    expect(screen.queryByText(/OpenCode/)).toBeNull();
  });

  it('gives its title the id that names the view', () => {
    renderComponent(BaseViewHeader, { props: { title: text('common.scheduledTasks'), titleId: 'tasks-title' } });

    expect(screen.getByRole('heading', { level: 1 }).id).toBe('tasks-title');
  });

  it('draws a mark before the title and a line of details under it, apart from its name', () => {
    renderComponent(BaseViewHeader, {
      props: { title: 'CSV import' },
      slots: { before: () => h('span', 'Bug'), details: () => [h('button', '#101'), h('span', 'dev-101')] },
    });

    const heading = screen.getByRole('heading', { level: 1, name: 'CSV import' });
    expect({
      row: heading.parentElement?.textContent,
      details: screen.getByRole('button', { name: '#101' }).parentElement?.textContent,
    }).toEqual({ row: 'BugCSV import', details: '#101dev-101' });
  });

  it.each([
    { isTitleFocusable: true, focused: 'CSV import', tabindex: '-1' },
    { isTitleFocusable: false, focused: 'Focus', tabindex: null },
  ])(
    'gives the focus to its title when a screen asks for it and it is focusable: $isTitleFocusable',
    async ({ isTitleFocusable, focused, tabindex }) => {
      const Screen = defineComponent(() => {
        const header = useTemplateRef<TitleHandle>('header');
        return () => [
          h(BaseViewHeader, { ref: 'header', title: 'CSV import', isTitleFocusable }),
          h('button', { type: 'button', onClick: () => header.value?.focusTitle() }, 'Focus'),
        ];
      });
      renderComponent(Screen);

      await userEvent.click(screen.getByRole('button', { name: 'Focus' }));

      // A browser gives the focus to a heading only when it has a tabindex.
      expect({ focused: document.activeElement?.textContent, tabindex: screen.getByRole('heading').getAttribute('tabindex') }).toEqual({
        focused,
        tabindex,
      });
    },
  );

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseViewHeader, {
      props: { title: text('common.scheduledTasks'), description: text('scheduling.tasks.description'), isTitleFocusable: true },
      slots: { before: () => h('span', 'Bug'), details: () => h('button', '#101') },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
