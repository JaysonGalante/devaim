import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionSummary } from '#shared/contract';
import { generateSessionSummary } from '#test-support/generators/session-summary.ts';
import { REFRESH_BUTTON_PLACE, cloneWithRefreshButtonPlace, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import SessionHistorySection from './SessionHistorySection.vue';

const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const RELEASE = generateSessionSummary({
  id: 'ses_release',
  title: 'Scheduled: Monday release',
  directory: '/Users/demo/worktrees/acme-101',
  updatedAt: new Date(NOW - 2 * HOUR_MS).toISOString(),
  projectTitle: 'CSV import ignores the row limit',
});
const UNTITLED = generateSessionSummary({
  id: 'ses_untitled',
  title: '',
  directory: '/Users/demo/code/billing',
  updatedAt: new Date(NOW - 3 * 24 * HOUR_MS).toISOString(),
});
const SESSIONS = [RELEASE, UNTITLED];
const READ = { isReading: false, readError: null, readAt: NOW, deleteError: null };

// The markup the old section drew (settings/history-section.ts, deleted when the section moved to Vue), around what its
// list held. The look of the section comes from its classes.
function drawOldSection(listContent: string): string {
  return [
    '<div class="settings-section"><div class="card-header"><h2 class="settings-section-title">History</h2>',
    `${REFRESH_BUTTON_PLACE}</div>`,
    '<p class="muted">The agent sessions OpenCode kept for this repository, newest first. Deleting a session deletes its conversation.</p>',
    '<input class="input" type="search" placeholder="Search the sessions" aria-label="Search the sessions">',
    `<div class="history-list">${listContent}</div></div>`,
  ].join('');
}
const OLD_ROWS = [
  { title: 'Scheduled: Monday release', place: 'Project: CSV import ignores the row limit', time: '2 hours ago' },
  { title: 'Untitled session', place: '/Users/demo/code/billing', time: '3 days ago' },
]
  .map(
    ({ title, place, time }) =>
      `<div class="history-row"><div class="history-text"><span class="connector-name">${title}</span><span class="muted">${place}</span></div>` +
      `<span class="muted">${time}</span><button class="button button-danger-quiet button-small" type="button">Delete</button></div>`,
  )
  .join('');

// The change the user approved: why the last deletion failed shows above the sessions, in an alert that stays in the
// page, hidden while there is none. The search field has an id from Vue, which nothing points to.
function withApprovedChanges(section: Element): Element {
  const alert = document.createElement('p');
  alert.className = 'form-error';
  alert.setAttribute('role', 'alert');
  alert.setAttribute('hidden', '');
  section.querySelector('.history-list')?.before(alert);
  return section;
}
const withoutGeneratedIds = (name: string, value: string) => (name === 'id' ? null : value);

function readRows(container: Element): string[][] {
  return [...container.querySelectorAll('.history-row')].map((row) => [...row.querySelectorAll('span')].map((span) => span.textContent));
}

function findSearchBox(name = 'Search the sessions'): HTMLElement {
  return screen.getByRole('searchbox', { name });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('SessionHistorySection', () => {
  it('shows each session with its title, its project or else its folder, when it was updated, and a Delete button, in the window language', () => {
    const { container } = renderComponent(SessionHistorySection, { props: { sessions: SESSIONS, ...READ } }, { language: 'fr' });

    expect({
      title: screen.getByRole('heading', { level: 2 }).textContent,
      refresh: screen.getAllByRole('button', { name: "Rafraîchir, à l'instant" }).length,
      search: findSearchBox('Rechercher une session').getAttribute('placeholder'),
      rows: readRows(container),
      deleteButtons: screen.getAllByRole('button', { name: 'Supprimer' }).length,
    }).toEqual({
      title: 'Historique',
      refresh: 1,
      search: 'Rechercher une session',
      rows: [
        ['Scheduled: Monday release', 'Projet\u00a0: CSV import ignores the row limit', 'il y a 2 heures'],
        ['Session sans titre', '/Users/demo/code/billing', 'il y a 3 jours'],
      ],
      deleteButtons: 2,
    });
  });

  it.each<{ label: string; sessions: SessionSummary[] | undefined; readError: Error | null; shown: string }>([
    { label: 'a loading line until the first read answers', sessions: undefined, readError: null, shown: "Chargement de l'historique…" },
    { label: 'that no session was found', sessions: [], readError: null, shown: 'Aucune session trouvée.' },
    {
      label: 'why the last read failed, even with sessions read before',
      sessions: SESSIONS,
      readError: new Error('opencode session list timed out'),
      shown: 'opencode session list timed out',
    },
    {
      label: 'why the first read failed',
      sessions: undefined,
      readError: new Error('opencode is missing'),
      shown: 'opencode is missing',
    },
  ])('shows in place of the sessions $label', ({ sessions, readError, shown }) => {
    const { container } = renderComponent(SessionHistorySection, { props: { ...READ, sessions, readError } }, { language: 'fr' });

    expect({ shown: container.querySelector('.history-list')?.textContent, rows: readRows(container).length }).toEqual({ shown, rows: 0 });
  });

  it.each([
    { label: 'title', query: 'monday', shown: ['Scheduled: Monday release'] },
    { label: 'project', query: 'CSV IMPORT', shown: ['Scheduled: Monday release'] },
    { label: 'folder, around spaces', query: '  billing ', shown: ['Untitled session'] },
    { label: 'title as the user reads it', query: 'untitled', shown: ['Untitled session'] },
  ])('finds the sessions by their $label, whatever the case', async ({ query, shown }) => {
    const { container } = renderComponent(SessionHistorySection, { props: { sessions: SESSIONS, ...READ } });

    await userEvent.type(findSearchBox(), query);

    expect(readRows(container).map(([title]) => title)).toEqual(shown);
  });

  it('says that no session was found when the search matches none', async () => {
    const { container } = renderComponent(SessionHistorySection, { props: { sessions: SESSIONS, ...READ } });

    await userEvent.type(findSearchBox(), 'nothing like this');

    expect(container.querySelector('.history-list')?.textContent).toBe('No session found.');
  });

  it.each<{ label: string; sessions: SessionSummary[] | undefined; readError: Error | null; shown: string }>([
    { label: 'why the last read failed', sessions: SESSIONS, readError: new Error('opencode is missing'), shown: 'opencode is missing' },
    { label: 'the loading line', sessions: undefined, readError: null, shown: 'Loading the history…' },
  ])('keeps $label while the user searches', async ({ sessions, readError, shown }) => {
    const { container } = renderComponent(SessionHistorySection, { props: { ...READ, sessions, readError } });

    await userEvent.type(findSearchBox(), 'monday');

    expect(container.querySelector('.history-list')?.textContent).toBe(shown);
  });

  it('draws the times again from when the sessions are read again, or searched, even when they did not change', async () => {
    const view = renderComponent(SessionHistorySection, { props: { sessions: SESSIONS, ...READ } });
    const readTimes = () => readRows(view.container).map(([, , time]) => time);
    const drawn = readTimes();
    vi.setSystemTime(NOW + HOUR_MS);
    await view.rerender({ sessions: SESSIONS, ...READ, deleteError: new Error('Session not found') });
    const drawnWithoutRead = readTimes();

    await view.rerender({ sessions: SESSIONS, ...READ, readAt: NOW + HOUR_MS });
    const drawnAfterRead = readTimes();
    vi.setSystemTime(NOW + 2 * HOUR_MS);
    await userEvent.type(findSearchBox(), ' ');

    expect({ drawn, drawnWithoutRead, drawnAfterRead, drawnAfterSearch: readTimes() }).toEqual({
      drawn: ['2 hours ago', '3 days ago'],
      drawnWithoutRead: ['2 hours ago', '3 days ago'],
      drawnAfterRead: ['3 hours ago', '3 days ago'],
      drawnAfterSearch: ['4 hours ago', '3 days ago'],
    });
  });

  it('says that it reads the sessions while it does', () => {
    renderComponent(SessionHistorySection, { props: { sessions: SESSIONS, ...READ, isReading: true } });

    expect(screen.getByRole('button', { name: 'Refresh, Reading…' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('asks to read the sessions again on Refresh, and to delete the session of a Delete button', async () => {
    const onRefresh = vi.fn();
    const onDelete = vi.fn();
    renderComponent(SessionHistorySection, { props: { sessions: SESSIONS, ...READ, onRefresh, onDelete } });

    await userEvent.click(screen.getByRole('button', { name: 'Refresh, just now' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Delete' })[1] ?? document.body);

    expect({ refreshes: onRefresh.mock.calls.length, deletions: onDelete.mock.calls }).toEqual({ refreshes: 1, deletions: [[UNTITLED]] });
  });

  it('says above the sessions why the last deletion failed, and keeps showing them', () => {
    const { container } = renderComponent(
      SessionHistorySection,
      { props: { sessions: SESSIONS, ...READ, deleteError: new Error('Session not found') } },
      { language: 'fr' },
    );
    const alert = screen.getByRole('alert');
    const list = container.querySelector('.history-list');

    expect({
      alert: alert.textContent,
      isAboveTheSessions: list !== null && alert.nextElementSibling === list,
      rows: readRows(container).length,
    }).toEqual({ alert: 'Session not found', isAboveTheSessions: true, rows: 2 });
  });

  it.each([
    { state: 'sessions', sessions: SESSIONS, readError: null, listContent: OLD_ROWS },
    { state: 'loading', sessions: undefined, readError: null, listContent: '<p class="muted">Loading the history…</p>' },
    { state: 'empty', sessions: [], readError: null, listContent: '<p class="muted">No session found.</p>' },
    {
      state: 'read error',
      sessions: SESSIONS,
      readError: new Error('opencode is missing'),
      listContent: '<p class="form-error" role="alert">opencode is missing</p>',
    },
  ])(
    'draws the markup of the old section, with the change the user approved, so it keeps its look: $state',
    ({ sessions, readError, listContent }) => {
      const { container } = renderComponent(SessionHistorySection, { props: { ...READ, sessions, readError } });
      const old = document.createElement('template');
      old.innerHTML = drawOldSection(listContent);
      const [section, legacy] = [container.firstElementChild, old.content.firstElementChild];
      if (!section || !legacy) throw new Error('A section drew nothing.');

      expect(describeMarkup(cloneWithRefreshButtonPlace(section), withoutGeneratedIds)).toEqual(
        describeMarkup(withApprovedChanges(legacy), withoutGeneratedIds),
      );
    },
  );

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(SessionHistorySection, {
      props: { sessions: SESSIONS, ...READ, deleteError: new Error('Session not found') },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
