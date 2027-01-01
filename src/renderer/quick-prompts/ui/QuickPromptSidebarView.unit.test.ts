import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateQuickPrompt } from '#test-support/generators/quick-prompt.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import QuickPromptSidebarView from './QuickPromptSidebarView.vue';

describe('QuickPromptSidebarView', () => {
  it('counts all prompts, folds the latest five, and marks the prompt on show', async () => {
    const selected = generateQuickPrompt();
    const prompts = [generateQuickPrompt(), selected, ...Array.from({ length: 5 }, () => generateQuickPrompt())];
    const listQuickPrompts = () => Promise.resolve(prompts);
    const app = createScreenApp({ devaim: createFakeDevaim({ listQuickPrompts }) });
    const onOpen = vi.fn();
    const { host } = await app.mountScreen(QuickPromptSidebarView, { selectedId: selected.id, onOpen });
    const toggle = await screen.findByRole('button', { name: 'Quick prompts (7)' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    await userEvent.click(toggle);
    const list = within(screen.getByRole('list'));
    const shown = list.getAllByRole('button');
    const current = list.getByRole('button', { current: 'page' });
    await userEvent.click(current);

    expect({
      expanded: toggle.getAttribute('aria-expanded'),
      titles: shown.map((button) => button.textContent.split('None')[0]?.trim()),
      opened: onOpen.mock.calls,
      accessibility: await listAxeViolations(host),
    }).toEqual({
      expanded: 'true',
      titles: prompts.slice(0, 5).map(({ title }) => title),
      opened: [[selected.id]],
      accessibility: [],
    });
  });
});
