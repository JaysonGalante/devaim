import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseRefreshButton from './BaseRefreshButton.vue';
import type { ButtonHandle } from './buttons.ts';

const MINUTE_MS = 60 * 1000;
const SYNC_NOW = text('settings.skills.syncNow');

function describeButton() {
  const button = screen.getByRole('button');
  return { shown: button.textContent, name: button.getAttribute('aria-label') ?? button.textContent, tooltip: button.title };
}

const readClasses = () => screen.getByRole('button').className.split(' ').sort();

describe('BaseRefreshButton', () => {
  it.each<{ language: Language; shown: string; name: string; tooltip: string }>([
    { language: 'en', shown: '2 min. ago', name: 'Refresh, 2 min. ago', tooltip: 'Refresh' },
    { language: 'fr', shown: 'il y a 2\u00a0min', name: 'Rafraîchir, il y a 2\u00a0min', tooltip: 'Rafraîchir' },
  ])('shows when the screen last read, and says in its name and its tooltip what it does: $language', ({ language, ...expected }) => {
    renderComponent(BaseRefreshButton, { props: { readAt: Date.now() - 2 * MINUTE_MS, isReading: false } }, { language });

    expect(describeButton()).toEqual(expected);
  });

  it('says that it reads in place of the time, while its arrow turns', () => {
    renderComponent(BaseRefreshButton, { props: { readAt: Date.now() - 2 * MINUTE_MS, isReading: true } });

    expect({ ...describeButton(), isTurning: screen.getByRole('button').classList.contains('is-turning') }).toEqual({
      shown: 'Reading…',
      name: 'Refresh, Reading…',
      tooltip: 'Refresh',
      isTurning: true,
    });
  });

  it('shows what it does before the first read, which has no time yet', () => {
    renderComponent(BaseRefreshButton, { props: { readAt: 0, isReading: false } });

    expect(describeButton()).toEqual({ shown: 'Refresh', name: 'Refresh', tooltip: '' });
  });

  it.each([{ isReading: false }, { isReading: true }])('keeps its words, read or not: $isReading', ({ isReading }) => {
    renderComponent(BaseRefreshButton, { props: { label: SYNC_NOW, isReading } });

    expect(describeButton()).toEqual({ shown: 'Sync now', name: 'Sync now', tooltip: '' });
  });

  it.each([
    { state: 'with a time', props: { readAt: 1, isReading: false }, classes: ['button-quiet'] },
    { state: 'with words', props: { label: SYNC_NOW, isReading: false }, classes: [] },
    { state: 'while it reads', props: { label: SYNC_NOW, isReading: true }, classes: ['is-turning'] },
    { state: 'while another action runs', props: { label: SYNC_NOW, isReading: false, isUnavailable: true }, classes: [] },
  ] as const)('takes the look of its state: $state', ({ props, classes }) => {
    renderComponent(BaseRefreshButton, { props });

    expect(readClasses()).toEqual(['button', 'button-small', 'refresh-button', ...classes].sort());
  });

  it('is described by nothing, as its name already says what its tooltip does', () => {
    renderComponent(BaseRefreshButton, { props: { readAt: Date.now(), isReading: false } });

    expect(screen.getByRole('button').getAttribute('aria-description')).toBe('');
  });

  it.each([
    { state: 'at rest', props: { isReading: false }, clicks: 1, unavailable: null },
    { state: 'while it reads', props: { isReading: true }, clicks: 0, unavailable: 'true' },
    { state: 'while another action runs', props: { isReading: false, isUnavailable: true }, clicks: 0, unavailable: 'true' },
  ])('reports $clicks clicks $state, and keeps the focus', async ({ props, clicks, unavailable }) => {
    const onClick = vi.fn();
    renderComponent(BaseRefreshButton, { props: { label: SYNC_NOW, ...props, onClick } });
    const button = screen.getByRole('button');

    await userEvent.click(button);

    expect({
      clicks: onClick.mock.calls.length,
      unavailable: button.getAttribute('aria-disabled'),
      isFocused: document.activeElement === button,
    }).toEqual({ clicks, unavailable, isFocused: true });
  });

  it('can be clicked again as soon as the read ends, while its arrow ends its turn', async () => {
    const onClick = vi.fn();
    const view = renderComponent(BaseRefreshButton, { props: { label: SYNC_NOW, isReading: true, onClick } });

    await view.rerender({ isReading: false });
    await userEvent.click(screen.getByRole('button'));

    expect({ clicks: onClick.mock.calls.length, isTurning: screen.getByRole('button').classList.contains('is-turning') }).toEqual({
      clicks: 1,
      isTurning: true,
    });
  });

  it('takes the focus when a screen gives it through its template ref, and passes on whether the page may scroll', () => {
    const button = ref<ButtonHandle | null>(null);
    renderComponent(defineComponent(() => () => h(BaseRefreshButton, { ref: button, label: SYNC_NOW, isReading: false })));
    const focus = vi.spyOn(screen.getByRole('button'), 'focus');

    button.value?.focus({ preventScroll: true });

    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  it('has no accessibility violations, reading or not', async () => {
    const Buttons = defineComponent(() => () => [
      h(BaseRefreshButton, { readAt: Date.now(), isReading: false }),
      h(BaseRefreshButton, { readAt: Date.now(), isReading: true }),
      h(BaseRefreshButton, { label: SYNC_NOW, isReading: true }),
    ]);
    const { container } = renderComponent(Buttons);

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
