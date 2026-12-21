import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { h } from 'vue';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseAsyncContent from './BaseAsyncContent.vue';

const content = { default: () => h('p', 'Loaded content') };

describe('BaseAsyncContent', () => {
  it('shows the loading line in the window language, and marks the area busy, while it loads', () => {
    const { container } = renderComponent(BaseAsyncContent, { props: { isLoading: true }, slots: content }, { language: 'fr' });

    expect({ text: container.textContent, isBusy: container.firstElementChild?.getAttribute('aria-busy') }).toEqual({
      text: 'Chargement…',
      isBusy: 'true',
    });
  });

  it('says what it loads, when told', () => {
    renderComponent(BaseAsyncContent, { props: { isLoading: true, loadingText: text('settings.accounts.loading') }, slots: content });

    expect(screen.getByText('Loading your accounts…')).toBeDefined();
  });

  it('shows the error as an alert, instead of the content, when loading failed', () => {
    renderComponent(BaseAsyncContent, {
      props: { isLoading: false, error: new UserFacingError('settings.memories.deleted') },
      slots: content,
    });

    expect({ alert: screen.getByRole('alert').textContent, content: screen.queryByText('Loaded content') }).toEqual({
      alert: 'The memory was deleted.',
      content: null,
    });
  });

  it('shows the content once loaded, and the area is no longer busy', async () => {
    const view = renderComponent(BaseAsyncContent, { props: { isLoading: true }, slots: content });

    await view.rerender({ isLoading: false, error: null });

    expect({ text: view.container.textContent, isBusy: view.container.firstElementChild?.hasAttribute('aria-busy') }).toEqual({
      text: 'Loaded content',
      isBusy: false,
    });
  });

  it.each([
    { name: 'the content', error: null, shown: 'Loaded content' },
    { name: 'the error', error: new Error('Disk full'), shown: 'Disk full' },
  ])('keeps $name while busy, such as while it reads again, and marks the area busy', async ({ error, shown }) => {
    const view = renderComponent(BaseAsyncContent, { props: { isLoading: false, isBusy: true, error }, slots: content });
    const area = view.container.firstElementChild;
    const before = { text: area?.textContent, isBusy: area?.getAttribute('aria-busy') };

    await view.rerender({ isLoading: false, isBusy: false, error });

    expect([before, { text: area?.textContent, isBusy: area?.hasAttribute('aria-busy') }]).toEqual([
      { text: shown, isBusy: 'true' },
      { text: shown, isBusy: false },
    ]);
  });

  it('has no accessibility violations, loading or failed', async () => {
    const loading = renderComponent(BaseAsyncContent, { props: { isLoading: true }, slots: content });
    const failed = renderComponent(BaseAsyncContent, { props: { isLoading: false, error: new Error('Disk full') }, slots: content });

    expect([...(await listAxeViolations(loading.container)), ...(await listAxeViolations(failed.container))]).toEqual([]);
  });
});
