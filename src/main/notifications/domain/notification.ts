import type { AgentEvent } from '#main/agents/domain/agent-event.ts';
import type { AppNotification, Project, ScheduledTask } from '#shared/contract';
import { text } from '#shared/errors.ts';

export type NotificationDraft = Omit<AppNotification, 'id' | 'createdAt' | 'isRead'>;

export function buildNotification(draft: NotificationDraft, { id, createdAt }: { id: string; createdAt: string }): AppNotification {
  return { ...draft, id, createdAt, isRead: false };
}

export function buildScheduledRunNotificationDraft(task: ScheduledTask): NotificationDraft | null {
  const target = { kind: 'scheduled-tasks', taskId: task.id } as const;
  const name = task.name;
  switch (task.lastRun?.status) {
    case 'succeeded':
      return { target, kind: 'scheduled-task', title: text('Scheduled task done'), body: text('{name} ran successfully.', { name }) };
    case 'missed':
      return { target, kind: 'scheduled-task', title: text('Scheduled task missed'), body: text('{name} did not run on time.', { name }) };
    case 'interrupted':
      return {
        target,
        kind: 'error',
        title: text('Scheduled task interrupted'),
        body: text('{name} stopped because devaim ended unexpectedly during the run.', { name }),
      };
    case 'failed':
      return {
        target,
        kind: 'error',
        title: text('Scheduled task failed'),
        body: text('{name} failed. Open its log to see why.', { name }),
      };
    case 'stopped':
      return task.lastRun.stopCause === 'quit'
        ? {
            target,
            kind: 'scheduled-task',
            title: text('Scheduled task stopped'),
            body: text('{name} stopped because devaim quit. Run it again if it still makes sense.', { name }),
          }
        : null;
    default:
      return null;
  }
}

export function buildInvestigationDoneNotificationDraft(project: Project): NotificationDraft {
  return {
    target: { kind: 'project', projectId: project.id },
    kind: 'investigation-done',
    title: text('Investigation done'),
    body: text('The agent finished the investigation of "{title}".', { title: project.issue.title }),
  };
}

export function buildAgentEventNotificationDraft(project: Project, event: AgentEvent): NotificationDraft {
  const target = { kind: 'project', projectId: project.id } as const;
  if (event.type === 'error') {
    return {
      target,
      kind: 'error',
      title: text('Agent stopped on an error'),
      body: text('{title}: {message}', { title: project.issue.title, message: event.message }),
    };
  }
  return {
    target,
    kind: 'agent-done',
    title: text('Agent finished'),
    body: text('"{title}" waits for you.', { title: project.issue.title }),
  };
}

export function buildUpdateAvailableNotificationDraft(version: string): NotificationDraft {
  return {
    target: { kind: 'settings', sectionId: 'about' },
    kind: 'update-available',
    title: text('devaim {version} is out', { version }),
    body: text('See what changed and install it in Settings → About.'),
  };
}

export function buildSetupFailedNotificationDraft(project: Project): NotificationDraft {
  return {
    target: { kind: 'project', projectId: project.id },
    kind: 'error',
    title: text('Setup failed'),
    body: text('The setup of "{title}" failed. Read the Setup tab, then retry.', { title: project.issue.title }),
  };
}
