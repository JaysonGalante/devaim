import { type QueryClient, queryOptions } from '@tanstack/vue-query';
import { markStale, runChange, write } from '#renderer/shared/cache/index.ts';
import { type AppNotification, NOTIFICATION_LIMIT } from '#shared/contract';
import type { NotificationGateway } from './ports.ts';

export interface NotificationData {
  queryClient: QueryClient;
  notifications: NotificationGateway;
}

const NOTIFICATIONS_KEY = ['notifications', 'list'] as const;

// The latest notifications first, read again each time it is asked for.
export function notificationsQuery(notifications: NotificationGateway) {
  return queryOptions({ queryKey: NOTIFICATIONS_KEY, queryFn: () => notifications.listNotifications() });
}

// The old window reads at the moments it always has: each call reaches the main process, even while an earlier read
// of the same data is still running, and writes what it reads.
export async function readNotifications({ queryClient, notifications }: NotificationData): Promise<AppNotification[]> {
  return write(queryClient, notificationsQuery(notifications).queryKey, await notifications.listNotifications());
}

// Writes each notification that notificationAdded carries first among the notifications, when they were read, and
// keeps the latest NOTIFICATION_LIMIT, as the main process does, until the returned function is called.
// notificationOpened, the user opening a notification of the desktop, keeps nothing: the old window subscribes to it.
export function connectNotifications({ queryClient, notifications }: NotificationData): () => void {
  return notifications.onNotificationAdded((notification) => {
    queryClient.setQueryData<AppNotification[]>(NOTIFICATIONS_KEY, (list) => list && [notification, ...list].slice(0, NOTIFICATION_LIMIT));
  });
}

// Marking the notifications read writes those the main process returns. Deleting them answers nothing: it marks them
// stale. A change that fails marks them stale too.

export async function markNotificationsRead({ queryClient, notifications }: NotificationData): Promise<AppNotification[]> {
  const answer = await runChange(
    () => notifications.markNotificationsRead(),
    () => markStale(queryClient, [NOTIFICATIONS_KEY]),
  );
  return write(queryClient, notificationsQuery(notifications).queryKey, answer);
}

export async function deleteNotifications({ queryClient, notifications }: NotificationData): Promise<void> {
  const markNotifications = () => markStale(queryClient, [NOTIFICATIONS_KEY]);
  await runChange(() => notifications.deleteNotifications(), markNotifications);
  await markNotifications();
}
