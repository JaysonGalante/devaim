import { type Mock, afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick } from 'vue';
import type { SessionSummary } from '#shared/contract';
import { type Text, rawText, text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateSessionSummary } from '#test-support/generators/session-summary.ts';
import { type ScreenApp, createScreenApp } from '#test-support/screen-app.ts';
import { markSessionHistoryStale, readSessionHistoryAgain } from './queries.ts';
import { type SessionHistory, useSessionHistory } from './use-session-history.ts';

const RELEASE = generateSessionSummary({ id: 'ses_release', title: 'Scheduled: Monday release' });
const UNTITLED = generateSessionSummary({ id: 'ses_untitled', title: '' });
const NOW = Date.parse('2026-12-19T12:00:00.000Z');

// The whole seconds from NOW to a time: vi.waitFor() moves the faked clock on by a few milliseconds at each check.
function countSecondsFromNow(time: number): number {
  return Math.floor((time - NOW) / 1000);
}

// A main process that lists these sessions at each read.
function listSessions(sessions: SessionSummary[]) {
  return vi.fn(() => Promise.resolve(sessions));
}

async function readHistoryIn(app: ScreenApp): Promise<SessionHistory> {
  const history = await app.mountComposable(useSessionHistory);
  await vi.waitFor(() => {
    expect(history.sessions.value ?? history.readError.value).not.toBeUndefined();
  });
  return history;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useSessionHistory', () => {
  it('reads the sessions once, and gives them with when they were read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const listSessionHistory = listSessions([RELEASE, UNTITLED]);
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory }) });

    const { sessions, readError, readAt, deleteError } = await readHistoryIn(app);

    expect({
      sessions: sessions.value,
      readError: readError.value,
      secondsToRead: countSecondsFromNow(readAt.value),
      deleteError: deleteError.value,
      reads: listSessionHistory.mock.calls.length,
    }).toEqual({ sessions: [RELEASE, UNTITLED], readError: null, secondsToRead: 0, deleteError: null, reads: 1 });
  });

  it('gives no session and no error while the first read has not answered', async () => {
    const { call: listSessionHistory } = answerWhenTold<[], SessionSummary[]>();
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory }) });

    const { sessions, readError } = await app.mountComposable(useSessionHistory);

    expect({ sessions: sessions.value, readError: readError.value }).toEqual({ sessions: undefined, readError: null });
  });

  it('gives why the last read failed, with the sessions read before, until a read succeeds', async () => {
    const listSessionHistory = vi
      .fn<() => Promise<SessionSummary[]>>()
      .mockResolvedValueOnce([RELEASE])
      .mockRejectedValueOnce(new Error('opencode is missing'))
      .mockResolvedValue([UNTITLED]);
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory }) });
    const { sessions, readError, refresh } = await readHistoryIn(app);

    refresh();
    await vi.waitFor(() => {
      expect(readError.value).not.toBeNull();
    });
    const afterFailure = { sessions: sessions.value, readError: readError.value?.message };
    refresh();
    await vi.waitFor(() => {
      expect(readError.value).toBeNull();
    });

    expect({ afterFailure, afterSuccess: sessions.value }).toEqual({
      afterFailure: { sessions: [RELEASE], readError: 'opencode is missing' },
      afterSuccess: [UNTITLED],
    });
  });

  it.each<{ label: string; readAgain: (history: SessionHistory, app: ScreenApp) => void }>([
    {
      label: 'the user asks to refresh',
      readAgain: (history) => {
        history.refresh();
      },
    },
    {
      label: 'the settings view shows the History',
      readAgain: (_, app) => {
        void readSessionHistoryAgain(app.data.queryClient);
      },
    },
  ])('reads the sessions again when $label, and tells when', async ({ readAgain }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const listSessionHistory = vi
      .fn<() => Promise<SessionSummary[]>>()
      .mockResolvedValueOnce([RELEASE])
      .mockResolvedValue([UNTITLED, RELEASE]);
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory }) });
    const history = await readHistoryIn(app);
    vi.setSystemTime(NOW + 60_000);

    readAgain(history, app);

    await vi.waitFor(() => {
      expect(history.sessions.value).toEqual([UNTITLED, RELEASE]);
    });
    expect({ reads: listSessionHistory.mock.calls.length, secondsToRead: countSecondsFromNow(history.readAt.value) }).toEqual({
      reads: 2,
      secondsToRead: 60,
    });
  });

  it.each([
    { label: 'by its title', session: RELEASE, title: rawText('Scheduled: Monday release') },
    { label: 'as an untitled session', session: UNTITLED, title: text('settings.history.untitledSession') },
  ])('asks the main process to delete a session, named $label, then reads the sessions left', async ({ session, title }) => {
    const listSessionHistory = vi
      .fn<() => Promise<SessionSummary[]>>()
      .mockResolvedValueOnce([RELEASE, UNTITLED])
      .mockResolvedValue([RELEASE, UNTITLED].filter((candidate) => candidate !== session));
    const deleteSession = vi.fn(() => Promise.resolve(true));
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory, deleteSession }) });
    const history = await readHistoryIn(app);

    history.deleteSession(session);

    await vi.waitFor(() => {
      expect(history.sessions.value).toHaveLength(1);
    });
    expect({
      calls: deleteSession.mock.calls,
      reads: listSessionHistory.mock.calls.length,
      deleteError: history.deleteError.value,
    }).toEqual({
      calls: [[session.id, title]],
      reads: 2,
      deleteError: null,
    });
  });

  it('reads nothing again when the user does not confirm the deletion', async () => {
    const listSessionHistory = listSessions([RELEASE]);
    const deleteSession = vi.fn(() => Promise.resolve(false));
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory, deleteSession }) });
    const history = await readHistoryIn(app);

    history.deleteSession(RELEASE);

    await vi.waitFor(() => {
      expect(deleteSession).toHaveBeenCalled();
    });
    await vi.waitFor(() => {
      expect(app.data.queryClient.isMutating()).toBe(0);
    });
    expect({
      reads: listSessionHistory.mock.calls.length,
      sessions: history.sessions.value,
      deleteError: history.deleteError.value,
    }).toEqual({
      reads: 1,
      sessions: [RELEASE],
      deleteError: null,
    });
  });

  it('gives why a deletion failed after the sessions it read again, and forgets it at the next read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const listSessionHistory = vi
      .fn<() => Promise<SessionSummary[]>>()
      .mockResolvedValueOnce([RELEASE, UNTITLED])
      .mockResolvedValue([RELEASE]);
    const app = createScreenApp({
      devaim: createFakeDevaim({ listSessionHistory, deleteSession: () => Promise.reject(new Error('Session not found')) }),
    });
    const history = await readHistoryIn(app);
    // The deletion reads the sessions again a minute after the first read, so that read changes what useQuery gives.
    vi.setSystemTime(NOW + 60_000);

    history.deleteSession(UNTITLED);
    await vi.waitFor(() => {
      expect(history.deleteError.value).not.toBeNull();
    });
    const afterFailure = {
      deleteError: history.deleteError.value?.message,
      sessions: history.sessions.value,
      reads: listSessionHistory.mock.calls.length,
    };
    history.refresh();
    await vi.waitFor(() => {
      expect(listSessionHistory).toHaveBeenCalledTimes(3);
    });

    await vi.waitFor(() => {
      expect(history.deleteError.value).toBeNull();
    });
    expect(afterFailure).toEqual({ deleteError: 'Session not found', sessions: [RELEASE], reads: 2 });
  });

  it('keeps why a deletion failed when the cache writes other data', async () => {
    const app = createScreenApp({
      devaim: createFakeDevaim({
        listSessionHistory: listSessions([RELEASE]),
        deleteSession: () => Promise.reject(new Error('Session not found')),
      }),
    });
    const history = await readHistoryIn(app);
    history.deleteSession(RELEASE);
    await vi.waitFor(() => {
      expect(history.deleteError.value).not.toBeNull();
    });

    app.data.queryClient.setQueryData(['another', 'key'], 'other data');

    await nextTick();
    expect(history.deleteError.value?.message).toBe('Session not found');
  });

  it('forgets why a deletion failed when the next read fails, and gives why that read failed', async () => {
    const listSessionHistory = vi
      .fn<() => Promise<SessionSummary[]>>()
      .mockResolvedValueOnce([RELEASE])
      .mockResolvedValueOnce([RELEASE])
      .mockRejectedValue(new Error('opencode is missing'));
    const app = createScreenApp({
      devaim: createFakeDevaim({ listSessionHistory, deleteSession: () => Promise.reject(new Error('Session not found')) }),
    });
    const history = await readHistoryIn(app);
    history.deleteSession(RELEASE);
    await vi.waitFor(() => {
      expect(history.deleteError.value).not.toBeNull();
    });

    history.refresh();

    await vi.waitFor(() => {
      expect(history.readError.value).not.toBeNull();
    });
    expect({ deleteError: history.deleteError.value, readError: history.readError.value?.message }).toEqual({
      deleteError: null,
      readError: 'opencode is missing',
    });
  });

  it('lets go of the query cache when the screen goes', async () => {
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory: listSessions([RELEASE]) }) });
    const queryCache = app.data.queryClient.getQueryCache();
    const subscribe = queryCache.subscribe.bind(queryCache);
    const unsubscribes: Array<Mock<() => void>> = [];
    vi.spyOn(queryCache, 'subscribe').mockImplementation((listener) => {
      const unsubscribe = vi.fn(subscribe(listener));
      unsubscribes.push(unsubscribe);
      return unsubscribe;
    });
    const { mounted } = await app.mountScreen(
      defineComponent(() => {
        useSessionHistory();
        return () => null;
      }),
      {},
    );
    const whileShown = unsubscribes.map((unsubscribe) => unsubscribe.mock.calls.length);

    mounted.unmount();
    await nextTick();

    expect({ whileShown, afterUnmount: unsubscribes.map((unsubscribe) => unsubscribe.mock.calls.length) }).toEqual({
      whileShown: [0],
      afterUnmount: [1],
    });
  });

  it('reads nothing when another context marks the history stale, such as starting an agent', async () => {
    const listSessionHistory = listSessions([RELEASE]);
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory }) });
    const history = await readHistoryIn(app);

    await markSessionHistoryStale(app.data.queryClient);

    expect({ reads: listSessionHistory.mock.calls.length, sessions: history.sessions.value }).toEqual({ reads: 1, sessions: [RELEASE] });
  });

  it('forgets why a deletion failed when the History is shown again and reads the sessions', async () => {
    const listSessionHistory = listSessions([RELEASE]);
    const app = createScreenApp({
      devaim: createFakeDevaim({ listSessionHistory, deleteSession: () => Promise.reject(new Error('Session not found')) }),
    });
    const history = await readHistoryIn(app);
    history.deleteSession(RELEASE);
    await vi.waitFor(() => {
      expect(history.deleteError.value).not.toBeNull();
    });

    await readSessionHistoryAgain(app.data.queryClient);

    await vi.waitFor(() => {
      expect(history.deleteError.value).toBeNull();
    });
  });

  it('forgets why a deletion failed when the user deletes another session', async () => {
    const { call: deleteSession, answers } = answerWhenTold<[string, Text], boolean>();
    const app = createScreenApp({ devaim: createFakeDevaim({ listSessionHistory: listSessions([RELEASE, UNTITLED]), deleteSession }) });
    const history = await readHistoryIn(app);
    history.deleteSession(UNTITLED);
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.reject(new Error('Session not found'));
    await vi.waitFor(() => {
      expect(history.deleteError.value).not.toBeNull();
    });

    history.deleteSession(RELEASE);

    await vi.waitFor(() => {
      expect(history.deleteError.value).toBeNull();
    });
    answers[1]?.resolve(false);
  });
});
