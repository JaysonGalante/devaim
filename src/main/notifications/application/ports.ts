import type { AppNotification } from '../../../shared/contract/notifications.ts';
import type { Collection } from '../../shared/infrastructure/json-collection.ts';

export type NotificationRepository = Collection<AppNotification>;

export interface DesktopNotifier {
  isWindowFocused(): boolean;
  show(notification: AppNotification): void;
}
