import type { NotificationDraft } from '#main/notifications/domain/notification.ts';
import type { AppNotification } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateNotification(overrides: Partial<AppNotification> = {}): AppNotification {
  const number = generateNumber();
  return {
    ...generateNotificationDraft(),
    id: `notification-${number}`,
    createdAt: '2026-12-13T10:00:00.000Z',
    isRead: false,
    ...overrides,
  };
}

export function generateNotificationDraft(overrides: Partial<NotificationDraft> = {}): NotificationDraft {
  const number = generateNumber();
  return {
    kind: 'scheduled-task',
    title: { key: 'notifications.taskDone.title', params: {} },
    body: { key: 'notifications.taskDone.body', params: { name: `Task ${number}` } },
    target: { kind: 'scheduled-tasks', taskId: `task-${number}` },
    ...overrides,
  };
}
