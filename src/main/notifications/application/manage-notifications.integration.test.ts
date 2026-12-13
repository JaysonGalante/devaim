import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTestCollection } from '#test-support/fakes.ts';
import { generateNotification } from '#test-support/generators/notification.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { AppNotification } from '../../../shared/contract/notifications.ts';
import { deleteNotifications, markNotificationsRead } from './manage-notifications.ts';

function setUpNotifications() {
  return { notifications: createTestCollection<AppNotification>(createTemporaryDirectory(), 'notification') };
}

describe('markNotificationsRead', () => {
  it('marks every notification as read', () => {
    const dependencies = setUpNotifications();
    dependencies.notifications.insert(generateNotification());
    dependencies.notifications.insert(generateNotification({ isRead: true }));

    const notifications = markNotificationsRead(dependencies);

    assert.deepEqual(
      notifications.map(({ isRead }) => isRead),
      [true, true],
    );
  });
});

describe('deleteNotifications', () => {
  it('deletes every notification', () => {
    const dependencies = setUpNotifications();
    dependencies.notifications.insert(generateNotification());

    deleteNotifications(dependencies);

    assert.deepEqual(dependencies.notifications.fetchAll(), []);
  });
});
