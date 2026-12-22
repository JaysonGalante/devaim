import type { AppNotification, NotificationKind, Project } from '#shared/contract';

// The tone that marks each kind of notification.
export const KIND_TONES = {
  'scheduled-task': 'accent',
  'investigation-done': 'success',
  'agent-done': 'neutral',
  error: 'danger',
  'update-available': 'accent',
} as const satisfies Record<NotificationKind, string>;

export function countUnread(notifications: readonly AppNotification[]): number {
  return notifications.filter(({ isRead }) => !isRead).length;
}

// Whether a click on a notification opens what it is about: a project that was deleted since cannot open.
export function isOpenable({ target }: AppNotification, projects: ReadonlyArray<Pick<Project, 'id'>>): boolean {
  return target.kind !== 'project' || projects.some(({ id }) => id === target.projectId);
}
