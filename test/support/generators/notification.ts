import type { AppNotification } from '../../../src/shared/contract/notifications.ts';
import type { NotificationDraft } from '../../../src/main/notifications/domain/notification.ts';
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
    title: { key: 'Scheduled task done', params: {} },
    body: { key: '{name} ran successfully.', params: { name: `Task ${number}` } },
    target: { kind: 'scheduled-tasks', taskId: `task-${number}` },
    ...overrides,
  };
}
