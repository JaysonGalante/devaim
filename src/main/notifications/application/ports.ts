import type { Collection } from '#main/shared/infrastructure/json-collection.ts';
import type { AppNotification } from '#shared/contract';

export type NotificationRepository = Collection<AppNotification>;

export interface DesktopNotifier {
  isWindowFocused(): boolean;
  show(notification: AppNotification): void;
}
