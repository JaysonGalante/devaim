import { describe, expect, it } from 'vitest';
import type { NotificationTarget } from '#shared/contract';
import { generateNotification } from '#test-support/generators/notification.ts';
import { countUnread, isOpenable } from './notification-list.ts';

describe('countUnread()', () => {
  it('counts the notifications not read yet', () => {
    const notifications = [
      generateNotification(),
      generateNotification({ isRead: true }),
      generateNotification(),
      generateNotification({ isRead: true }),
      generateNotification({ isRead: true }),
    ];

    expect([countUnread(notifications), countUnread([])]).toEqual([2, 0]);
  });
});

describe('isOpenable()', () => {
  it.each<{ about: string; target: NotificationTarget; expected: boolean }>([
    { about: 'a project', target: { kind: 'project', projectId: 'project-1' }, expected: true },
    { about: 'a deleted project', target: { kind: 'project', projectId: 'project-2' }, expected: false },
    { about: 'a scheduled task', target: { kind: 'scheduled-tasks', taskId: 'task-1' }, expected: true },
    { about: 'Settings → About', target: { kind: 'settings', sectionId: 'about' }, expected: true },
  ])('is $expected for a notification about $about', ({ target, expected }) => {
    const notification = generateNotification({ target });

    expect(isOpenable(notification, [{ id: 'project-0' }, { id: 'project-1' }])).toBe(expected);
  });
});
