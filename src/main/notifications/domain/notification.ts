import type { AgentEvent } from '#main/agents/domain/agent-event.ts';
import type { AppNotification, Project, ScheduledTask } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';

export type NotificationDraft = Omit<AppNotification, 'id' | 'createdAt' | 'isRead'>;

export function buildNotification(draft: NotificationDraft, { id, createdAt }: { id: string; createdAt: string }): AppNotification {
  return { ...draft, id, createdAt, isRead: false };
}

export function buildScheduledRunNotificationDraft(task: ScheduledTask): NotificationDraft | null {
  const target = { kind: 'scheduled-tasks', taskId: task.id } as const;
  const name = task.name;
  const status = task.lastRun?.status;
  switch (status) {
    case 'succeeded':
      return {
        target,
        kind: 'scheduled-task',
        title: text('notifications.taskDone.title'),
        body: text('notifications.taskDone.body', { name }),
      };
    case 'missed':
      return {
        target,
        kind: 'scheduled-task',
        title: text('notifications.taskMissed.title'),
        body: text('notifications.taskMissed.body', { name }),
      };
    case 'interrupted':
      return {
        target,
        kind: 'error',
        title: text('notifications.taskInterrupted.title'),
        body: text('notifications.taskInterrupted.body', { name }),
      };
    case 'failed':
      return {
        target,
        kind: 'error',
        title: text('notifications.taskFailed.title'),
        body: text('notifications.taskFailed.body', { name }),
      };
    case 'stopped':
      return task.lastRun?.stopCause === 'quit'
        ? {
            target,
            kind: 'scheduled-task',
            title: text('notifications.taskStopped.title'),
            body: text('notifications.taskStopped.body', { name }),
          }
        : null;
    case 'running':
    case undefined:
      return null;
    default:
      throw new UnreachableCaseError(status);
  }
}

export function buildInvestigationDoneNotificationDraft(project: Project): NotificationDraft {
  return {
    target: { kind: 'project', projectId: project.id },
    kind: 'investigation-done',
    title: text('notifications.investigationDone.title'),
    body: text('notifications.investigationDone.body', { title: project.issue.title }),
  };
}

export function buildAgentEventNotificationDraft(project: Project, event: AgentEvent): NotificationDraft {
  const target = { kind: 'project', projectId: project.id } as const;
  if (event.type === 'error') {
    return {
      target,
      kind: 'error',
      title: text('notifications.agentError.title'),
      body: text('notifications.agentError.body', { title: project.issue.title, message: event.message }),
    };
  }
  return {
    target,
    kind: 'agent-done',
    title: text('notifications.agentDone.title'),
    body: text('notifications.agentDone.body', { title: project.issue.title }),
  };
}

export function buildUpdateAvailableNotificationDraft(version: string): NotificationDraft {
  return {
    target: { kind: 'settings', sectionId: 'about' },
    kind: 'update-available',
    title: text('notifications.updateAvailable.title', { version }),
    body: text('notifications.updateAvailable.body'),
  };
}

export function buildSetupFailedNotificationDraft(project: Project): NotificationDraft {
  return {
    target: { kind: 'project', projectId: project.id },
    kind: 'error',
    title: text('notifications.setupFailed.title'),
    body: text('notifications.setupFailed.body', { title: project.issue.title }),
  };
}
