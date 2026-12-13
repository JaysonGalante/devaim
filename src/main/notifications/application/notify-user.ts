import crypto from 'node:crypto';
import type { DevaimEvents } from '../../../shared/contract/devaim-api.ts';
import { type AppNotification, NOTIFICATION_LIMIT } from '../../../shared/contract/notifications.ts';
import type { DevaimFileChange } from '../../../shared/contract/projects.ts';
import { AGENT_EVENT_FILE, isMainAgentEvent, parseAgentEvent } from '../../agents/domain/agent-event.ts';
import type { ProjectRepository } from '../../projects/application/ports.ts';
import { INVESTIGATION_STATUS_FILE, isInvestigationDone } from '../../projects/domain/investigation-status.ts';
import type { SettingsStore } from '../../settings/application/ports.ts';
import {
  type NotificationDraft,
  buildAgentEventNotificationDraft,
  buildInvestigationDoneNotificationDraft,
  buildNotification,
} from '../domain/notification.ts';
import type { DesktopNotifier, NotificationRepository } from './ports.ts';

export interface NotificationDependencies {
  settings: SettingsStore;
  notifications: NotificationRepository;
  desktopNotifier: DesktopNotifier;
  notify<Event extends keyof DevaimEvents>(event: Event, payload: DevaimEvents[Event]): void;
}

export function notifyUser(dependencies: NotificationDependencies, draft: NotificationDraft): AppNotification | null {
  if (dependencies.settings.fetch().mutedNotificationKinds.includes(draft.kind)) return null;
  if (draft.kind === 'agent-done' && dependencies.desktopNotifier.isWindowFocused()) return null;
  const notification = buildNotification(draft, { id: crypto.randomUUID(), createdAt: new Date().toISOString() });
  dependencies.notifications.replaceAll([notification, ...dependencies.notifications.fetchAll()].slice(0, NOTIFICATION_LIMIT));
  dependencies.notify('notificationAdded', notification);
  dependencies.desktopNotifier.show(notification);
  return notification;
}

export function notifyUserOfFileChange(
  dependencies: NotificationDependencies & { projects: ProjectRepository },
  { change, previousContent }: { change: DevaimFileChange; previousContent: string | null },
): void {
  if (!dependencies.projects.has(change.projectId)) return;
  const project = dependencies.projects.fetch(change.projectId);
  if (change.fileName === INVESTIGATION_STATUS_FILE && isInvestigationDone(change.content) && !isInvestigationDone(previousContent)) {
    notifyUser(dependencies, buildInvestigationDoneNotificationDraft(project));
  }
  if (change.fileName === AGENT_EVENT_FILE) {
    const event = parseAgentEvent(change.content);
    if (event && isMainAgentEvent(event, project.agentSessionId))
      notifyUser(dependencies, buildAgentEventNotificationDraft(project, event));
  }
}
