import type { AppNotification } from '../../../shared/contract/notifications.ts';
import type { NotificationRepository } from './ports.ts';

export function listNotifications({ notifications }: { notifications: NotificationRepository }): AppNotification[] {
  return notifications.fetchAll();
}

export function markNotificationsRead({ notifications }: { notifications: NotificationRepository }): AppNotification[] {
  notifications.replaceAll(notifications.fetchAll().map((notification) => ({ ...notification, isRead: true })));
  return notifications.fetchAll();
}

export function deleteNotifications({ notifications }: { notifications: NotificationRepository }): void {
  notifications.replaceAll([]);
}
