import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import { ICONS } from '../icons.ts';
import BaseDisclosurePill from './BaseDisclosurePill.vue';

const PROPS = { label: 'dev-101', ariaLabel: { raw: 'Branch: dev-101' }, icon: 'branch', panelId: 'panel', isOpen: false } as const;

describe('BaseDisclosurePill', () => {
  it('shows its value, named by what the value is, and tells whether its panel is open', async () => {
    const view = renderComponent(BaseDisclosurePill, { props: PROPS });
    view.container.insertAdjacentHTML('beforeend', '<p id="panel">The panel of the screen</p>');
    const pill = screen.getByRole('button', { name: 'Branch: dev-101' });
    const read = () => [pill.textContent.trim(), pill.getAttribute('aria-expanded'), pill.getAttribute('aria-controls')];

    const closed = read();
    await view.rerender({ isOpen: true });

    expect({ closed, open: read() }).toEqual({ closed: ['dev-101', 'false', null], open: ['dev-101', 'true', 'panel'] });
    expect(await listAxeViolations(view.container)).toEqual([]);
  });

  it('reports its click, and leaves the panel to the screen', async () => {
    const onClick = vi.fn();
    renderComponent(BaseDisclosurePill, { props: { ...PROPS, onClick } });

    await userEvent.click(screen.getByRole('button'));

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('false');
  });

  it('is described by its problem, in the window language, even while its panel is closed', async () => {
    const problem = text('errors.projects.baseBranch', { branch: 'dev' });
    const view = renderComponent(BaseDisclosurePill, { props: PROPS }, { language: 'fr' });
    const readIcon = () => view.container.querySelector('path')?.getAttribute('d');
    const before = { problem: screen.queryByRole('button', { description: /./ }), icon: readIcon() };

    await view.rerender({ problem });

    expect({ before, icon: readIcon() }).toEqual({ before: { problem: null, icon: ICONS.branch[0].line }, icon: ICONS.warning[0].line });
    expect(screen.getByRole('button', { name: 'Branch: dev-101', description: 'Choisissez une autre branche que dev.' })).toBeDefined();
  });

  it('goes by its value alone without a longer name, such as "More"', () => {
    renderComponent(BaseDisclosurePill, { props: { label: 'More', panelId: 'panel', isOpen: false, isQuiet: true } });

    expect(screen.getByRole('button', { name: 'More' })).toBeDefined();
  });
});
