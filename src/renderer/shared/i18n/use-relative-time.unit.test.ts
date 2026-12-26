import { render } from '@testing-library/vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, shallowRef } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import AppText from './AppText.vue';
import type { RelativeTimeStyle } from './relative-time.ts';
import { createI18n } from './text-renderer.ts';
import { useRelativeTime } from './use-relative-time.ts';

const NOW = new Date('2026-12-24T10:00:00.000Z').getTime();
const MINUTE_MS = 60 * 1000;

const toDate = (time: number) => new Date(time).toISOString();

function showTime(date: string | null, { language, style }: { language?: Language; style?: RelativeTimeStyle } = {}) {
  const isoDate = shallowRef(date);
  const Time = defineComponent(() => {
    const time = useRelativeTime(() => isoDate.value, style);
    return () => (time.value ? h(AppText, { text: time.value }) : 'no date');
  });
  const view = render(Time, { global: { plugins: [createI18n(language ?? 'en')] } });
  return { view, isoDate, read: () => view.container.textContent };
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useRelativeTime', () => {
  it.each<{ language: Language; expected: string[] }>([
    { language: 'en', expected: ['just now', '1 minute ago', '5 minutes ago', '2 hours ago'] },
    { language: 'fr', expected: ["à l'instant", 'il y a 1 minute', 'il y a 5 minutes', 'il y a 2 heures'] },
  ])('moves as time goes by, in the window language: $language', async ({ language, expected }) => {
    const { read } = showTime(toDate(NOW), { language });
    const seen = [read()];

    for (const minutes of [1, 4, 115]) {
      await vi.advanceTimersByTimeAsync(minutes * MINUTE_MS);
      seen.push(read());
    }

    expect(seen).toEqual(expected);
  });

  it('counts from the moment that the date changes, even between two ticks of its clock', async () => {
    const { isoDate, read } = showTime(toDate(NOW - 5 * MINUTE_MS));
    await vi.advanceTimersByTimeAsync(20 * 1000);

    isoDate.value = toDate(Date.now());
    await nextTick();

    expect(read()).toBe('just now');
  });

  it('writes the time in the short style, where there is little room', () => {
    const { read } = showTime(toDate(NOW - 5 * MINUTE_MS), { style: 'short' });

    expect(read()).toBe('5 min. ago');
  });

  it('gives nothing without a date', () => {
    const { read } = showTime(null);

    expect(read()).toBe('no date');
  });

  it('stops its clock with its screen', () => {
    const { view } = showTime(toDate(NOW));
    const clocks = vi.getTimerCount();

    view.unmount();

    expect([clocks, vi.getTimerCount()]).toEqual([1, 0]);
  });
});
