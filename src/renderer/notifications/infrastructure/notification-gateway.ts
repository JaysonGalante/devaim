import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { NOTIFICATION_METHODS, type NotificationGateway } from '../application/ports.ts';

export function createNotificationGateway(devaim: DevaimApi = window.devaim): NotificationGateway {
  return pickDevaimMethods(devaim, NOTIFICATION_METHODS);
}
