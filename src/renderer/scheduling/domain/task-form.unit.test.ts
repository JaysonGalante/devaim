import { describe, expect, it } from 'vitest';
import type { Schedule, ScheduledTask } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import type { MessageKey } from '#shared/i18n/text.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { type TaskForm, listRunPlaces, toTaskFields, toTaskForm } from './task-form.ts';

const NOW = new Date('2026-12-22T12:00');
const YESTERDAY = '2026-12-21T12:00';
const TOMORROW = '2026-12-23T12:00';
const IN_TWO_DAYS = '2026-12-24T12:00';
const FORM: TaskForm = { ...toTaskForm(null), name: 'Monday release', prompt: 'List the flags.' };
const once = (at: string): Schedule => ({ kind: 'once', at });
const weekly: Schedule = { kind: 'weekly', days: [2, 0], time: '09:30' };

const save = (form: Partial<TaskForm>, task: ScheduledTask | null = null) => toTaskFields({ ...FORM, ...form }, { task, now: NOW });

describe('toTaskForm', () => {
  it('starts a new task on Mondays at noon, in the repository, with the default model', () => {
    expect(toTaskForm(null)).toEqual({
      name: '',
      prompt: '',
      projectId: '',
      scheduleKind: 'weekly',
      days: [1],
      time: '12:00',
      date: '',
      agent: { model: null, variant: null },
      isAutoApproved: false,
    });
  });

  it.each([
    { schedule: weekly, fields: { scheduleKind: 'weekly', days: [2, 0], time: '09:30', date: '' } },
    { schedule: once(TOMORROW), fields: { scheduleKind: 'once', days: [], time: '12:00', date: TOMORROW } },
  ])('holds what a task runs, and when: $schedule.kind', ({ schedule, fields }) => {
    const task = generateScheduledTask({
      name: 'Digest',
      prompt: 'Sum up.',
      projectId: 'project-1',
      schedule,
      model: 'openai/gpt-5',
      variant: 'high',
      isAutoApproved: true,
    });

    expect(toTaskForm(task)).toEqual({
      name: 'Digest',
      prompt: 'Sum up.',
      projectId: 'project-1',
      ...fields,
      agent: { model: 'openai/gpt-5', variant: 'high' },
      isAutoApproved: true,
    });
  });
});

describe('listRunPlaces', () => {
  const project = generateProject({ issue: generateIssue({ title: 'CSV import' }) });
  const list = (task: ScheduledTask | null) => {
    const render = createTextRenderer('en');
    return listRunPlaces(task, [project]).map(({ value, label }) => [value, render(label)]);
  };
  const places = [
    ['', 'The repository'],
    [project.id, 'Project: CSV import'],
  ];

  it.each([
    { task: 'a new task', held: null },
    { task: 'a task of the repository', held: generateScheduledTask() },
    { task: 'a task of a project', held: generateScheduledTask({ projectId: project.id }) },
  ])('lists the repository and the projects for $task', ({ held }) => {
    expect(list(held)).toEqual(places);
  });

  it('keeps the deleted project of a task', () => {
    const task = generateScheduledTask({ projectId: 'deleted-project' });

    expect(list(task)).toEqual([places[0], ['deleted-project', 'A deleted project'], places[1]]);
  });
});

describe('toTaskFields', () => {
  it('gives the fields of a new task, active, with its name and its prompt trimmed', () => {
    const fields = save({ name: ' Monday release ', prompt: '\nList the flags.\n', agent: { model: 'openai/gpt-5', variant: 'low' } });

    expect(fields).toEqual({
      name: 'Monday release',
      prompt: 'List the flags.',
      projectId: null,
      schedule: { kind: 'weekly', days: [1], time: '12:00' },
      model: 'openai/gpt-5',
      variant: 'low',
      isAutoApproved: false,
      isEnabled: true,
    });
  });

  it('gives the project, the permissions and the date chosen, without what the other kind of schedule holds', () => {
    const fields = save({ projectId: 'project-1', isAutoApproved: true, scheduleKind: 'once', date: TOMORROW });

    expect(fields).toMatchObject({ projectId: 'project-1', isAutoApproved: true, schedule: { kind: 'once', at: TOMORROW } });
    expect(Object.keys(fields.schedule)).toEqual(['kind', 'at']);
  });

  it.each<{ problem: string; form: Partial<TaskForm>; key: MessageKey }>([
    { problem: 'a name of spaces', form: { name: '  ' }, key: 'scheduling.taskDialog.missingName' },
    { problem: 'a prompt of spaces', form: { prompt: ' \n' }, key: 'scheduling.taskDialog.missingPrompt' },
    { problem: 'no day', form: { days: [] }, key: 'scheduling.taskDialog.missingDay' },
    { problem: 'no time', form: { time: '' }, key: 'scheduling.taskDialog.missingTime' },
    { problem: 'no date', form: { scheduleKind: 'once' }, key: 'scheduling.taskDialog.missingDateTime' },
    { problem: 'a date in the past', form: { scheduleKind: 'once', date: YESTERDAY }, key: 'scheduling.taskDialog.pastDate' },
    { problem: 'the time it is', form: { scheduleKind: 'once', date: '2026-12-22T12:00' }, key: 'scheduling.taskDialog.pastDate' },
    { problem: 'several of them, by the first', form: { name: '', prompt: '', days: [] }, key: 'scheduling.taskDialog.missingName' },
  ])('refuses $problem', ({ form, key }) => {
    expect(() => save(form)).toThrow(new UserFacingError(key));
  });

  it.each<{ chosen: string; form: Partial<TaskForm> }>([
    { chosen: 'each week, with a date in the past left in the other kind', form: { scheduleKind: 'weekly', date: YESTERDAY } },
    { chosen: 'once, with no day and no time left in the other kind', form: { scheduleKind: 'once', date: TOMORROW, days: [], time: '' } },
  ])('checks only the kind of schedule chosen: $chosen', ({ form }) => {
    expect(save(form).schedule.kind).toBe(form.scheduleKind);
  });

  // devaim keeps the date of a task as the last one scheduled when it pauses the task on that date.
  it.each<{
    task: string;
    schedule: Schedule;
    isEnabled?: boolean;
    scheduledFor?: string;
    next: Partial<TaskForm>;
    isEnabledAfter: boolean;
  }>([
    { task: 'an active one, renamed', schedule: weekly, isEnabled: true, next: {}, isEnabledAfter: true },
    { task: 'a paused weekly one, moved', schedule: weekly, scheduledFor: YESTERDAY, next: { time: '10:00' }, isEnabledAfter: false },
    { task: 'one paused before its date, moved', schedule: once(TOMORROW), next: { date: IN_TWO_DAYS }, isEnabledAfter: false },
    {
      task: 'one paused before its date, moved once that date has passed',
      schedule: once(YESTERDAY),
      scheduledFor: '2026-12-20T09:00',
      next: { date: TOMORROW },
      isEnabledAfter: false,
    },
    {
      task: 'one never scheduled, moved once its date has passed',
      schedule: once(YESTERDAY),
      next: { date: TOMORROW },
      isEnabledAfter: false,
    },
    { task: 'one that ran, renamed', schedule: once(YESTERDAY), scheduledFor: YESTERDAY, next: {}, isEnabledAfter: false },
    { task: 'one that ran, moved', schedule: once(YESTERDAY), scheduledFor: YESTERDAY, next: { date: TOMORROW }, isEnabledAfter: true },
    {
      task: 'one that ran, renamed since, then moved',
      schedule: once(YESTERDAY),
      scheduledFor: '2026-12-22T09:00',
      next: { date: TOMORROW },
      isEnabledAfter: true,
    },
    {
      task: 'one that ran, now each week',
      schedule: once(YESTERDAY),
      scheduledFor: YESTERDAY,
      next: { scheduleKind: 'weekly', days: [1] },
      isEnabledAfter: true,
    },
  ])('leaves a task $isEnabledAfter as active once saved: $task', ({ schedule, isEnabled = false, scheduledFor, next, isEnabledAfter }) => {
    const lastScheduledFor = scheduledFor ? new Date(scheduledFor).toISOString() : null;
    const task = generateScheduledTask({ schedule, isEnabled, lastScheduledFor });

    expect(save({ ...toTaskForm(task), ...next }, task).isEnabled).toBe(isEnabledAfter);
  });

  it.each([{ isEnabled: false }, { isEnabled: true }])(
    'refuses another date in the past for a task whose date has passed, active or not: $isEnabled',
    ({ isEnabled }) => {
      const task = generateScheduledTask({ schedule: once(YESTERDAY), isEnabled });

      expect(() => save({ ...toTaskForm(task), date: '2026-12-20T12:00' }, task)).toThrow(
        new UserFacingError('scheduling.taskDialog.pastDate'),
      );
    },
  );
});
