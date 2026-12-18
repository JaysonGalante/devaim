export { NOTIFICATION_GATEWAY, type NotificationGateway } from './application/ports.ts';
export {
  type NotificationData,
  deleteNotifications,
  markNotificationsRead,
  notificationsQuery,
  readNotifications,
} from './application/queries.ts';
