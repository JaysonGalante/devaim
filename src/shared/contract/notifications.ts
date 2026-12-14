import type { TranslatableText } from '../i18n/text.ts';

export const NOTIFICATION_KINDS = ['scheduled-task', 'investigation-done', 'agent-done', 'error', 'update-available'] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_LIMIT = 100;

export type NotificationTarget =
  | { kind: 'project'; projectId: string }
  | { kind: 'scheduled-tasks'; taskId: string }
  | { kind: 'settings'; sectionId: 'about' };

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: TranslatableText;
  body: TranslatableText;
  target: NotificationTarget;
  createdAt: string;
  isRead: boolean;
}
