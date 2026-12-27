import crypto from 'node:crypto';
import { AGENT_EVENT_FILE, isMainAgentEvent, parseAgentEvent } from '#main/agents/domain/agent-event.ts';
import type { ProjectRepository } from '#main/projects/application/ports.ts';
import { INVESTIGATION_STATUS_FILE, isInvestigationDone } from '#main/projects/domain/investigation-status.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import { type AppNotification, type DevaimEvents, type DevaimFileChange, NOTIFICATION_LIMIT } from '#shared/contract';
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
  const notification = createNotification(dependencies, draft);
  if (notification) dependencies.desktopNotifier.show(notification);
  return notification;
}

export function createNotification(dependencies: NotificationDependencies, draft: NotificationDraft): AppNotification | null {
  if (dependencies.settings.fetch().mutedNotificationKinds.includes(draft.kind)) return null;
  if (draft.kind === 'agent-done' && dependencies.desktopNotifier.isWindowFocused()) return null;
  const notification = buildNotification(draft, { id: crypto.randomUUID(), createdAt: new Date().toISOString() });
  dependencies.notifications.replaceAll([notification, ...dependencies.notifications.fetchAll()].slice(0, NOTIFICATION_LIMIT));
  dependencies.notify('notificationAdded', notification);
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
    // A turn that the user stopped is no news to them.
    if (event && (event.type === 'idle' || event.type === 'error') && isMainAgentEvent(event, project.agentSessionId))
      notifyUser(dependencies, buildAgentEventNotificationDraft(project, event));
  }
}
