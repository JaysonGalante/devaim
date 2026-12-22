import type { Project, Schedule, ScheduledTask, TaskFields } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';

// What the dialog of a task holds. It keeps the fields of both kinds of schedule, so that none is lost while the user
// tries the other kind.
export interface TaskForm {
  name: string;
  prompt: string;
  // Empty for the repository.
  projectId: string;
  scheduleKind: Schedule['kind'];
  days: readonly number[];
  time: string;
  date: string;
  agent: { readonly model: string | null; readonly variant: string | null };
  isAutoApproved: boolean;
}

const DEFAULT_SCHEDULE = { kind: 'weekly', days: [1], time: '12:00' } as const satisfies Schedule;

// The fields of the dialog as it opens, on a task, or on a new one.
export function toTaskForm(task: ScheduledTask | null): TaskForm {
  const schedule = task?.schedule ?? DEFAULT_SCHEDULE;
  return {
    name: task?.name ?? '',
    prompt: task?.prompt ?? '',
    projectId: task?.projectId ?? '',
    scheduleKind: schedule.kind,
    days: schedule.kind === 'weekly' ? schedule.days : [],
    time: schedule.kind === 'weekly' ? schedule.time : DEFAULT_SCHEDULE.time,
    date: schedule.kind === 'once' ? schedule.at : '',
    agent: { model: task?.model ?? null, variant: task?.variant ?? null },
    isAutoApproved: task?.isAutoApproved ?? false,
  };
}

// Where a task can run: the repository, or a project. A task whose project was deleted keeps it in the list, so that
// saving the task for another reason does not move it.
export function listRunPlaces(task: ScheduledTask | null, projects: readonly Project[]): Array<{ value: string; label: Text }> {
  const deletedProjectId = task?.projectId && !projects.some(({ id }) => id === task.projectId) ? task.projectId : null;
  return [
    { value: '', label: text('scheduling.taskDialog.repository') },
    ...(deletedProjectId ? [{ value: deletedProjectId, label: text('scheduling.taskDialog.deletedProject') }] : []),
    ...projects.map(({ id, issue }) => ({ value: id, label: text('scheduling.taskDialog.project', { title: issue.title }) })),
  ];
}

// The fields to save, from what the dialog holds, for a new task or the one it edits. It throws what the user has to
// fill in or change first, in the order of the fields.
export function toTaskFields(form: TaskForm, { task, now }: { task: ScheduledTask | null; now: Date }): TaskFields {
  const name = form.name.trim();
  if (!name) throw new UserFacingError('scheduling.taskDialog.missingName');
  const prompt = form.prompt.trim();
  if (!prompt) throw new UserFacingError('scheduling.taskDialog.missingPrompt');
  const schedule = toSchedule(form);
  if (hasPassed(schedule, now) && !isSameDate(schedule, task?.schedule)) throw new UserFacingError('scheduling.taskDialog.pastDate');
  return {
    name,
    prompt,
    projectId: form.projectId || null,
    schedule,
    model: form.agent.model,
    variant: form.agent.variant,
    isAutoApproved: form.isAutoApproved,
    isEnabled: !task || task.isEnabled || (isPausedOnItsDate(task) && !hasPassed(schedule, now)),
  };
}

function toSchedule({ scheduleKind, days, time, date }: TaskForm): Schedule {
  if (scheduleKind === 'once') {
    if (!date) throw new UserFacingError('scheduling.taskDialog.missingDateTime');
    return { kind: 'once', at: date };
  }
  if (days.length === 0) throw new UserFacingError('scheduling.taskDialog.missingDay');
  if (!time) throw new UserFacingError('scheduling.taskDialog.missingTime');
  return { kind: 'weekly', days: [...days], time };
}

// Whether the task runs once, and devaim paused it as its date came: it then keeps that date as the last one scheduled,
// or a later one once edited. A task that the user paused before its date keeps an earlier one.
function isPausedOnItsDate({ schedule, lastScheduledFor }: ScheduledTask): boolean {
  return schedule.kind === 'once' && lastScheduledFor !== null && new Date(lastScheduledFor) >= new Date(schedule.at);
}

// Whether the date of a schedule that runs once is behind: it runs no more.
function hasPassed(schedule: Schedule, now: Date): boolean {
  return schedule.kind === 'once' && new Date(schedule.at) <= now;
}

function isSameDate(schedule: Schedule, other: Schedule | undefined): boolean {
  return schedule.kind === 'once' && other?.kind === 'once' && schedule.at === other.at;
}
