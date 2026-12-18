import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const NOTIFICATION_METHODS = [
  'listNotifications',
  'markNotificationsRead',
  'deleteNotifications',
  'onNotificationAdded',
  'onNotificationOpened',
] as const;

export type NotificationGateway = Pick<DevaimApi, (typeof NOTIFICATION_METHODS)[number]>;

export const NOTIFICATION_GATEWAY: InjectionKey<NotificationGateway> = Symbol('NotificationGateway');
