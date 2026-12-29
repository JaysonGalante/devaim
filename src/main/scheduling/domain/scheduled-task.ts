import { buildOpencodeArgs } from '#main/agents/domain/opencode-command.ts';
import { buildModelReference } from '#main/agents/domain/opencode-config.ts';
import type { ScheduledTask, TaskFields, TaskStopCause, TaskView } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { type TranslatableText, text } from '#shared/i18n/text.ts';
import { computeLatestDueRunAt, computeNextRunAt } from './schedule.ts';

const MISSED_RUN_GRACE_MS = 10 * 60 * 1000;
const EDITABLE_FIELDS: Record<keyof TaskFields, true> = {
  name: true,
  prompt: true,
  schedule: true,
  projectId: true,
  model: true,
  variant: true,
  isAutoApproved: true,
  isEnabled: true,
};

export function buildScheduledTask(fields: TaskFields, { id, now }: { id: string; now: Date }): ScheduledTask {
  assertTaskFields(fields);
  return { ...fields, id, createdAt: now.toISOString(), lastScheduledFor: null, lastRun: null };
}

export function assertTaskFields(fields: Partial<TaskFields>): void {
  for (const field of Object.keys(fields)) {
    if (!(field in EDITABLE_FIELDS)) throw new Error(`The app cannot change the task field ${field}.`);
  }
}

export function isRescheduled(changes: Partial<TaskFields>): boolean {
  return changes.schedule !== undefined || changes.isEnabled === true;
}

export function buildTaskView(task: ScheduledTask, now: Date): TaskView {
  return { ...task, nextRunAt: task.isEnabled ? (computeNextRunAt(task.schedule, now)?.toISOString() ?? null) : null };
}

export function findDueRun(task: ScheduledTask, now: Date): { dueRunAt: Date; isMissed: boolean } | null {
  if (!task.isEnabled) return null;
  const dueRunAt = computeLatestDueRunAt(task.schedule, { after: new Date(task.lastScheduledFor ?? task.createdAt), now });
  return dueRunAt ? { dueRunAt, isMissed: now.getTime() - dueRunAt.getTime() > MISSED_RUN_GRACE_MS } : null;
}

export function buildRunArgs(task: ScheduledTask): string[] {
  return buildOpencodeArgs([
    'run',
    '--title',
    `Scheduled: ${task.name}`,
    ...(task.model ? ['--model', buildModelReference(task.model, task.variant)] : []),
    ...(task.isAutoApproved ? ['--auto'] : []),
    task.prompt,
  ]);
}

export function describeStopCause(cause: TaskStopCause): TranslatableText {
  switch (cause) {
    case 'quit':
      return text('scheduling.log.stoppedByQuit');
    case 'project-move':
      return text('scheduling.log.stoppedByMove');
    case 'project-deletion':
      return text('scheduling.log.stoppedByDeletion');
    case 'task-deletion':
      return text('scheduling.log.stoppedByTaskDeletion');
    default:
      throw new UnreachableCaseError(cause);
  }
}
