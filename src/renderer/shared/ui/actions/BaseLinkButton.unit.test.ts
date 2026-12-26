import { screen } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { rawText, text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseLinkButton from './BaseLinkButton.vue';

describe('BaseLinkButton', () => {
  it('is a button named by its label, in the window language, that reports a click', async () => {
    const onClick = vi.fn();
    renderComponent(BaseLinkButton, { props: { label: text('settings.about.seeRelease'), onClick } }, { language: 'fr' });

    await userEvent.click(screen.getByRole('button', { name: 'Voir la version sur GitHub' }));

    expect(onClick).toHaveBeenCalledOnce();
  });

  it('is a link to its address when it has one, and reports the click', async () => {
    const onClick = vi.fn((event: MouseEvent) => {
      event.preventDefault();
    });
    renderComponent(BaseLinkButton, {
      props: { label: text('review.report.openComment'), href: 'https://github.com/acme/app/issues/7', onClick },
    });
    const link = screen.getByRole('link', { name: 'Open the comment on GitHub' });

    await userEvent.click(link);

    expect({ href: link.getAttribute('href'), clicks: onClick.mock.calls.length }).toEqual({
      href: 'https://github.com/acme/app/issues/7',
      clicks: 1,
    });
  });

  it.each([
    { href: undefined, role: 'button' },
    { href: '#top', role: 'link' },
  ] as const)('takes a longer name, which holds its label, as a $role', ({ href, role }) => {
    const ariaLabel = rawText('Edit the comment, line 15');
    renderComponent(BaseLinkButton, { props: { label: text('common.edit'), ariaLabel, href } });

    expect(screen.getByRole(role, { name: 'Edit the comment, line 15' }).textContent.trim()).toBe('Edit');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseLinkButton, { props: { label: text('settings.about.seeRelease') } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
