import { QueryClient, type QueryKey, useQuery } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { tasksQuery } from '#renderer/scheduling/index.ts';
import { INVOKE_METHODS, type InvokeApi, NOTIFICATION_LIMIT } from '#shared/contract';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateNotification } from '#test-support/generators/notification.ts';
import { recordMarksOutside } from '#test-support/marks.ts';
import {
  type NotificationData,
  connectNotifications,
  deleteNotifications,
  markNotificationsRead,
  notificationsQuery,
  readNotifications,
} from './queries.ts';

const first = generateNotification({ id: 'notification-1' });
const second = generateNotification({ id: 'notification-2' });
const added = generateNotification({ id: 'notification-3' });

function setUpNotifications(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient();
  const data: NotificationData = { queryClient, notifications: devaim };
  return { devaim, queryClient, data };
}

// Fills the notifications, and a key of another context, so a test sees which ones a change writes and which it marks
// stale.
function seedEveryKey(queryClient: QueryClient, devaim: FakeDevaim) {
  const keys: Record<string, QueryKey> = {
    notifications: notificationsQuery(devaim).queryKey,
    tasks: tasksQuery(devaim).queryKey,
  };
  const seeded: Record<string, unknown> = { notifications: [first, second], tasks: { seeded: 'tasks' } };
  for (const [name, key] of Object.entries(keys)) queryClient.setQueryData(key, seeded[name]);
  return {
    listStale: () =>
      Object.entries(keys)
        .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
        .map(([name]) => name)
        .sort(),
    listWritten: () =>
      Object.entries(keys)
        .map(([name, key]) => [name, queryClient.getQueryData(key)])
        .filter(([name, cached]) => JSON.stringify(cached) !== JSON.stringify(seeded[name as string])),
    listMarksOutside: recordMarksOutside(queryClient),
  };
}

function listCalledMethods(devaim: FakeDevaim): string[] {
  return INVOKE_METHODS.filter((method) => devaim[method].mock.calls.length > 0);
}

// A read that answers after a timer: only a change that waits for the screen to read again sees its answer.
function answerLater(answer: unknown) {
  return () =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve(answer);
      }, 20);
    });
}

describe('the notifications', () => {
  it('notificationsQuery reads through listNotifications each time it is asked for', async () => {
    const answer = vi.fn().mockResolvedValueOnce([first]).mockResolvedValueOnce([second]);
    const { devaim, queryClient } = setUpNotifications({ listNotifications: answer });

    const read = [await queryClient.query(notificationsQuery(devaim)), await queryClient.query(notificationsQuery(devaim))];

    expect(read).toEqual([[first], [second]]);
    expect(answer.mock.calls).toEqual([[], []]);
  });

  it('is read by the old window for each call, even while an earlier one is still running, and written', async () => {
    const answer = vi.fn().mockResolvedValueOnce([first]).mockResolvedValueOnce([second]);
    const { devaim, queryClient, data } = setUpNotifications({ listNotifications: answer });

    const read = await Promise.all([readNotifications(data), readNotifications(data)]);

    expect(read).toEqual([[first], [second]]);
    expect(answer).toHaveBeenCalledTimes(2);
    expect(queryClient.getQueryData(notificationsQuery(devaim).queryKey)).toEqual([second]);
  });
});

const read = [
  { ...first, isRead: true },
  { ...second, isRead: true },
];

describe('the changes of the notifications', () => {
  it.each([
    { change: 'markNotificationsRead', run: markNotificationsRead, answer: read, written: [['notifications', read]], stale: [] },
    { change: 'deleteNotifications', run: deleteNotifications, answer: undefined, written: [], stale: ['notifications'] },
  ] as const)(
    '$change writes the notifications it returns, or marks them stale, with no other call',
    async ({ change, run, answer, written, stale }) => {
      const { devaim, queryClient, data } = setUpNotifications({ [change]: () => Promise.resolve(answer) });
      const keys = seedEveryKey(queryClient, devaim);

      const returned = await run(data);

      expect(returned).toEqual(answer);
      expect(devaim[change]).toHaveBeenCalledWith();
      expect(keys.listWritten()).toEqual(written);
      expect(keys.listStale()).toEqual(stale);
      expect(keys.listMarksOutside()).toEqual([]);
      expect(listCalledMethods(devaim)).toEqual([change]);
    },
  );

  it.each([
    { change: 'markNotificationsRead', run: markNotificationsRead },
    { change: 'deleteNotifications', run: deleteNotifications },
  ] as const)('$change marks the notifications stale when it fails, and fails the same way', async ({ change, run }) => {
    const { devaim, queryClient, data } = setUpNotifications({ [change]: () => Promise.reject(new Error('Disk full')) });
    const keys = seedEveryKey(queryClient, devaim);

    await expect(run(data)).rejects.toThrow('Disk full');

    expect(keys.listWritten()).toEqual([]);
    expect(keys.listStale()).toEqual(['notifications']);
    expect(keys.listMarksOutside()).toEqual([]);
  });

  it.each([
    { change: 'deleteNotifications', run: deleteNotifications, call: () => Promise.resolve(), ends: 'ends' },
    { change: 'deleteNotifications', run: deleteNotifications, call: () => Promise.reject(new Error('Disk full')), ends: 'fails' },
    { change: 'markNotificationsRead', run: markNotificationsRead, call: () => Promise.reject(new Error('Disk full')), ends: 'fails' },
  ] as const)('$change has a screen showing the notifications read them again before it $ends', async ({ change, run, call }) => {
    const list = vi.fn().mockResolvedValueOnce([first]).mockImplementationOnce(answerLater([]));
    const { devaim, queryClient, data } = setUpNotifications({ [change]: call, listNotifications: list });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(notificationsQuery(devaim), queryClient));
    try {
      await vi.waitUntil(() => shown?.isSuccess.value);

      await run(data).catch(() => null);

      expect(list).toHaveBeenCalledTimes(2);
      expect(shown?.data.value).toEqual([]);
    } finally {
      screen.stop();
    }
  });
});

describe('the notifications that notificationAdded brings', () => {
  it('writes each notification first among those read, with no call, until it is disconnected', () => {
    const { devaim, queryClient } = setUpNotifications();
    const keys = seedEveryKey(queryClient, devaim);
    const disconnect = connectNotifications({ queryClient, notifications: devaim });

    devaim.emit('notificationAdded', added);
    const whileConnected = keys.listWritten();
    disconnect();
    devaim.emit('notificationAdded', generateNotification());

    expect(whileConnected).toEqual([['notifications', [added, first, second]]]);
    expect(queryClient.getQueryData(notificationsQuery(devaim).queryKey)).toEqual([added, first, second]);
    expect(keys.listStale()).toEqual([]);
    expect(keys.listMarksOutside()).toEqual([]);
    expect(listCalledMethods(devaim)).toEqual([]);
    expect(devaim.countListeners('notificationAdded')).toBe(0);
  });

  it('keeps the latest notifications, as many as the main process keeps', () => {
    const { devaim, queryClient } = setUpNotifications();
    const full = Array.from({ length: NOTIFICATION_LIMIT }, () => generateNotification());
    queryClient.setQueryData(notificationsQuery(devaim).queryKey, full);
    const disconnect = connectNotifications({ queryClient, notifications: devaim });

    devaim.emit('notificationAdded', added);
    disconnect();

    expect(queryClient.getQueryData(notificationsQuery(devaim).queryKey)).toEqual([added, ...full.slice(0, -1)]);
  });

  it('writes nothing into notifications no screen read yet, and keeps nothing of a notification opened', () => {
    const { devaim, queryClient } = setUpNotifications();
    const disconnect = connectNotifications({ queryClient, notifications: devaim });

    devaim.emit('notificationAdded', added);
    devaim.emit('notificationOpened', added);
    disconnect();

    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(devaim.countListeners('notificationOpened')).toBe(0);
  });
});
