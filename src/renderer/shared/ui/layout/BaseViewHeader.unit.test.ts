import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { h } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseButton from '../actions/BaseButton.vue';
import BaseViewHeader from './BaseViewHeader.vue';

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

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseViewHeader, {
      props: { title: text('common.scheduledTasks'), description: text('scheduling.tasks.description') },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
