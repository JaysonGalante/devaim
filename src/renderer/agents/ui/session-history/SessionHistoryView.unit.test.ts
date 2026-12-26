import type { QueryClient } from '@tanstack/vue-query';
import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionSummary } from '#shared/contract';
import { rawText } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateSessionSummary } from '#test-support/generators/session-summary.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { readSessionHistoryAgain } from '../../application/queries.ts';
import SessionHistoryView from './SessionHistoryView.vue';

const RELEASE = generateSessionSummary({ id: 'ses_release', title: 'Scheduled: Monday release' });
const REVIEW = generateSessionSummary({ id: 'ses_review', title: 'Review the release notes' });
const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;

// A main process that lists these sessions at each read, then those of the next lists.
function listSessions(...lists: SessionSummary[][]) {
  const listSessionHistory = vi.fn<() => Promise<SessionSummary[]>>();
  for (const sessions of lists.slice(0, -1)) listSessionHistory.mockResolvedValueOnce(sessions);
  return listSessionHistory.mockResolvedValue(lists.at(-1) ?? []);
}

const findRefresh = () => screen.getByRole('button', { name: /^Refresh/ });

function readShownTimes(host: HTMLElement): string[] {
  return [...host.querySelectorAll('.history-row > .muted')].map((time) => time.textContent);
}

function readShownTitles(host: HTMLElement): string[] {
  return [...host.querySelectorAll('.history-row .connector-name')].map((title) => title.textContent);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('SessionHistoryView', () => {
  it('shows a loading line until the sessions are read, then the sessions and when they were read, in the window language', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const { call: listSessionHistory, answers } = answerWhenTold<[], SessionSummary[]>();
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory }), language: 'fr' });
    const { host } = await app.mountScreen(SessionHistoryView, {});
    const readState = () => ({
      list: host.querySelector('.history-list')?.textContent,
      refresh: screen.getByRole('button', { name: /^Rafraîchir/ }).textContent,
    });
    const before = readState();
    vi.setSystemTime(NOW + HOUR_MS);

    answers[0]?.resolve([RELEASE, REVIEW]);

    await vi.waitFor(() => {
      expect(readShownTitles(host)).toEqual(['Scheduled: Monday release', 'Review the release notes']);
    });
    await vi.waitFor(() => {
      expect(readState().refresh).toBe("à l'instant");
    });
    expect({ before, title: screen.getByRole('heading', { level: 2 }).textContent }).toEqual({
      before: { list: "Chargement de l'historique…", refresh: 'Lecture…' },
      title: 'Historique',
    });
  });

  it.each<{ label: string; readAgain: (queryClient: QueryClient) => Promise<unknown> }>([
    { label: 'on Refresh', readAgain: () => userEvent.click(findRefresh()) },
    {
      label: 'each time the settings view shows the History',
      readAgain: (queryClient) => readSessionHistoryAgain(queryClient),
    },
  ])('reads the sessions again $label', async ({ readAgain }) => {
    const listSessionHistory = listSessions([RELEASE], [REVIEW, RELEASE]);
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory }) });
    const { host } = await app.mountScreen(SessionHistoryView, {});
    await vi.waitFor(() => {
      expect(readShownTitles(host)).toEqual(['Scheduled: Monday release']);
    });

    await readAgain(app.data.queryClient);

    await vi.waitFor(() => {
      expect(readShownTitles(host)).toEqual(['Review the release notes', 'Scheduled: Monday release']);
    });
    expect(listSessionHistory).toHaveBeenCalledTimes(2);
  });

  it('draws the times again after a read that gives the same sessions', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const updated = generateSessionSummary({ updatedAt: new Date(NOW - 2 * HOUR_MS).toISOString() });
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory: listSessions([updated]) }) });
    const { host } = await app.mountScreen(SessionHistoryView, {});
    await vi.waitFor(() => {
      expect(readShownTimes(host)).toEqual(['2 hours ago']);
    });
    vi.setSystemTime(NOW + HOUR_MS);

    await userEvent.click(findRefresh());

    await vi.waitFor(() => {
      expect(readShownTimes(host)).toEqual(['3 hours ago']);
    });
  });

  it('deletes a session once the main process confirms it, by its title, then shows the sessions left', async () => {
    const listSessionHistory = listSessions([RELEASE, REVIEW], [REVIEW]);
    const deleteSession = vi.fn(() => Promise.resolve(true));
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory, deleteSession }) });
    const { host } = await app.mountScreen(SessionHistoryView, {});
    await vi.waitFor(() => {
      expect(readShownTitles(host)).toHaveLength(2);
    });

    await userEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0] ?? document.body);

    await vi.waitFor(() => {
      expect(readShownTitles(host)).toEqual(['Review the release notes']);
    });
    expect(deleteSession.mock.calls).toEqual([['ses_release', rawText('Scheduled: Monday release')]]);
  });

  it('keeps the sessions and the focus when a deletion fails, and says why above them until Refresh reads them again', async () => {
    const listSessionHistory = listSessions([RELEASE, REVIEW]);
    const app = createScreenApp({
      devaim: createFakeDevaim({ listSessionHistory, deleteSession: () => Promise.reject(new Error('Session not found')) }),
    });
    const { host } = await app.mountScreen(SessionHistoryView, {});
    await vi.waitFor(() => {
      expect(readShownTitles(host)).toHaveLength(2);
    });
    const deleteButton = screen.getAllByRole('button', { name: 'Delete' })[1];

    await userEvent.click(deleteButton ?? document.body);
    await vi.waitFor(() => {
      expect(screen.queryByRole('alert')?.textContent).toBe('Session not found');
    });
    const afterFailure = {
      titles: readShownTitles(host),
      isDeleteFocused: deleteButton !== undefined && deleteButton === document.activeElement,
      reads: listSessionHistory.mock.calls.length,
    };
    await userEvent.click(findRefresh());

    await vi.waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
    expect(afterFailure).toEqual({
      titles: ['Scheduled: Monday release', 'Review the release notes'],
      isDeleteFocused: true,
      reads: 2,
    });
  });

  it('shows why the read failed in place of the sessions', async () => {
    const app = createScreenApp({
      devaim: createFakeDevaim({ listSessionHistory: () => Promise.reject(new Error('opencode is missing')) }),
    });
    const { host } = await app.mountScreen(SessionHistoryView, {});

    await vi.waitFor(() => {
      expect(host.querySelector('.history-list')?.textContent).toBe('opencode is missing');
    });
  });

  it('has no accessibility violations', async () => {
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory: listSessions([RELEASE, REVIEW]) }) });
    const { host } = await app.mountScreen(SessionHistoryView, {});
    await vi.waitFor(() => {
      expect(readShownTitles(host)).toHaveLength(2);
    });

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
