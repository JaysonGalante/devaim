import { describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { AppNotification, InvokeApi } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateNotification } from '#test-support/generators/notification.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { type NotificationCenter, useNotificationCenter } from './use-notification-center.ts';

const PROJECT = generateProject();
const UNREAD = generateNotification();
const READ = generateNotification({ isRead: true });

// The notifications behind the bell, once the first read ended. The main process holds UNREAD and READ, unless told.
async function setUpCenter({ onOpened = () => undefined, ...calls }: Partial<InvokeApi> & { onOpened?: () => void } = {}) {
  const devaim = createFakeDevaim({ listNotifications: () => Promise.resolve([UNREAD, READ]), ...calls });
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [PROJECT]);
  const center = await app.mountComposable(() => useNotificationCenter({ onOpened }));
  await vi.waitFor(() => {
    expect(app.data.queryClient.isFetching()).toBe(0);
  });
  return { app, devaim, center };
}

function readIds({ notifications }: NotificationCenter): string[] | undefined {
  return notifications.value?.map(({ id }) => id);
}

describe('useNotificationCenter()', () => {
  it('gives the notifications the main process keeps, and the projects of the window, without reading them again', async () => {
    const { devaim, center } = await setUpCenter();

    expect({
      ids: readIds(center),
      projects: center.projects.value,
      error: center.error.value,
      lastAdded: center.lastAdded.value,
      reads: devaim.listNotifications.mock.calls.length,
      projectReads: devaim.listProjects.mock.calls.length,
    }).toEqual({ ids: [UNREAD.id, READ.id], projects: [PROJECT], error: null, lastAdded: null, reads: 1, projectReads: 0 });
  });

  it('adds each notification that arrives first, and tells it as the last one, with no other read', async () => {
    const { devaim, center } = await setUpCenter();
    const added = [generateNotification(), generateNotification()] as const;

    devaim.emit('notificationAdded', added[0]);
    const afterFirst = { last: center.lastAdded.value, count: center.addedCount.value };
    devaim.emit('notificationAdded', added[1]);

    expect({
      afterFirst,
      afterSecond: { last: center.lastAdded.value, count: center.addedCount.value },
      ids: readIds(center),
      reads: devaim.listNotifications.mock.calls.length,
    }).toEqual({
      afterFirst: { last: added[0], count: 1 },
      afterSecond: { last: added[1], count: 2 },
      ids: [added[1].id, added[0].id, UNREAD.id, READ.id],
      reads: 1,
    });
  });

  it('reads the notifications again when one arrives after the first read failed', async () => {
    const listNotifications = vi
      .fn<InvokeApi['listNotifications']>()
      .mockRejectedValueOnce(new Error('Unreadable'))
      .mockResolvedValue([UNREAD]);
    const { devaim, center } = await setUpCenter({ listNotifications });
    const before = { ids: readIds(center), error: center.error.value?.message };

    devaim.emit('notificationAdded', UNREAD);

    await vi.waitFor(() => {
      expect(readIds(center)).toEqual([UNREAD.id]);
    });
    expect({ before, error: center.error.value, lastAdded: center.lastAdded.value }).toEqual({
      before: { ids: undefined, error: 'Unreadable' },
      error: null,
      lastAdded: UNREAD,
    });
  });

  it('marks the notifications as read, unless each one is', async () => {
    const markNotificationsRead = vi.fn(() => Promise.resolve([{ ...UNREAD, isRead: true }, READ]));
    const { center } = await setUpCenter({ markNotificationsRead });

    center.markRead();
    await vi.waitFor(() => {
      expect(center.notifications.value?.every(({ isRead }) => isRead)).toBe(true);
    });
    center.markRead();
    await nextTick();

    expect(markNotificationsRead).toHaveBeenCalledTimes(1);
  });

  it('marks as read a notification that arrives while it marks the earlier ones', async () => {
    const { call: markNotificationsRead, answers } = answerWhenTold<[], AppNotification[]>();
    const { devaim, center } = await setUpCenter({ markNotificationsRead });

    center.markRead();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    devaim.emit('notificationAdded', generateNotification());
    center.markRead();

    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    for (const answer of answers) answer.resolve([]);
  });

  it('tells why marking them as read failed, until it works', async () => {
    const markNotificationsRead = vi
      .fn<InvokeApi['markNotificationsRead']>()
      .mockRejectedValueOnce(new Error('Disk full'))
      .mockResolvedValue([{ ...UNREAD, isRead: true }]);
    const { center } = await setUpCenter({ markNotificationsRead });

    center.markRead();
    await vi.waitFor(() => {
      expect(center.error.value?.message).toBe('Disk full');
    });
    center.markRead();

    await vi.waitFor(() => {
      expect({ error: center.error.value, isRead: center.notifications.value?.[0]?.isRead }).toEqual({ error: null, isRead: true });
    });
  });

  it('deletes every notification, tells while it runs, and that it worked', async () => {
    const { call: deleteNotifications, answers } = answerWhenTold<[], undefined>();
    const listNotifications = vi.fn<InvokeApi['listNotifications']>().mockResolvedValueOnce([UNREAD]).mockResolvedValue([]);
    const { center } = await setUpCenter({ deleteNotifications, listNotifications });

    const clearing = center.clear();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const isClearingWhileItRuns = center.isClearing.value;
    answers[0]?.resolve(undefined);

    expect({ isCleared: await clearing, isClearingWhileItRuns }).toEqual({ isCleared: true, isClearingWhileItRuns: true });
    expect({ ids: readIds(center), error: center.error.value, isClearing: center.isClearing.value }).toEqual({
      ids: [],
      error: null,
      isClearing: false,
    });
  });

  it('says that it cleared nothing while it marks them as read', async () => {
    const { call: markNotificationsRead, answers } = answerWhenTold<[], AppNotification[]>();
    const { center } = await setUpCenter({ markNotificationsRead });

    center.markRead();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const { value: isClearing } = center.isClearing;
    answers[0]?.resolve([]);

    expect(isClearing).toBe(false);
  });

  it('keeps the notifications when deleting them fails, tells why, and forgets it once the list closes', async () => {
    const { center } = await setUpCenter({
      listNotifications: () => Promise.resolve([READ]),
      deleteNotifications: () => Promise.reject(new Error('Disk full')),
    });

    const isCleared = await center.clear();
    const failed = { isCleared, ids: readIds(center), error: center.error.value?.message };
    center.markRead();
    await nextTick();

    expect({ failed, error: center.error.value }).toEqual({
      failed: { isCleared: false, ids: [READ.id], error: 'Disk full' },
      error: null,
    });
  });

  it('tells why deleting them failed when the list closed meanwhile, and marks nothing as read then', async () => {
    const { call: deleteNotifications, answers } = answerWhenTold<[], undefined>();
    const { devaim, center } = await setUpCenter({ deleteNotifications });

    const clearing = center.clear();
    await vi.waitFor(() => {
      expect(center.isClearing.value).toBe(true);
    });
    center.markRead();
    answers[0]?.reject(new Error('Disk full'));

    expect({
      isCleared: await clearing,
      error: center.error.value?.message,
      marks: devaim.markNotificationsRead.mock.calls.length,
    }).toEqual({ isCleared: false, error: 'Disk full', marks: 0 });
  });

  it.each([
    { deletion: 'works', deleteNotifications: () => Promise.resolve(), error: 'Unreadable' },
    { deletion: 'fails', deleteNotifications: () => Promise.reject(new Error('Disk full')), error: 'Disk full' },
  ])('tells "$error" when the deletion $deletion and the read after it fails', async ({ deleteNotifications, error }) => {
    const listNotifications = vi
      .fn<InvokeApi['listNotifications']>()
      .mockResolvedValueOnce([UNREAD])
      .mockRejectedValue(new Error('Unreadable'));
    const { center } = await setUpCenter({ deleteNotifications, listNotifications });

    await center.clear();

    expect({ ids: readIds(center), error: center.error.value?.message }).toEqual({ ids: [UNREAD.id], error });
  });

  it('gives the notification of the system that the user clicks, until its screen goes', async () => {
    const opened: string[] = [];
    const devaim = createFakeDevaim({ listNotifications: () => Promise.resolve([]) });
    const app = createScreenApp({ devaim });
    app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, []);
    const listenersBefore = devaim.countListeners('notificationAdded');
    const Screen = defineComponent(() => {
      useNotificationCenter({ onOpened: ({ id }) => opened.push(id) });
      return () => null;
    });
    const { mounted } = await app.mountScreen(Screen, {});

    devaim.emit('notificationOpened', READ);
    mounted.unmount();
    await nextTick();
    devaim.emit('notificationOpened', UNREAD);

    expect({
      opened,
      openedListeners: devaim.countListeners('notificationOpened'),
      addedListenersLeft: devaim.countListeners('notificationAdded') - listenersBefore,
    }).toEqual({ opened: [READ.id], openedListeners: 0, addedListenersLeft: 0 });
  });
});
