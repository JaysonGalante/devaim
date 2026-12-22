import { describe, expect, it } from 'vitest';
import type { TaskRunStatus } from '#shared/contract';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { RUN_STATUS_TONES, chooseTaskAfterDeletion, describeRunStatus, describeSetup } from './task-list.ts';

const render = createTextRenderer('en');
const PROJECT = generateProject({ issue: generateIssue({ title: 'CSV import' }) });

describe('describeRunStatus', () => {
  it.each<{ status: TaskRunStatus; label: string; tone: string }>([
    { status: 'running', label: 'Running', tone: 'accent' },
    { status: 'succeeded', label: 'Succeeded', tone: 'success' },
    { status: 'failed', label: 'Failed', tone: 'danger' },
    { status: 'missed', label: 'Missed', tone: 'warning' },
    { status: 'interrupted', label: 'Interrupted', tone: 'warning' },
    { status: 'stopped', label: 'Stopped', tone: 'neutral' },
  ])('calls a run that is $status "$label", in the $tone tone', ({ status, label, tone }) => {
    expect({ label: render(describeRunStatus(status)), tone: RUN_STATUS_TONES[status] }).toEqual({ label, tone });
  });
});

describe('describeSetup', () => {
  it.each([
    { task: {}, setup: 'Runs in the repository' },
    { task: { projectId: PROJECT.id }, setup: 'Runs in the project "CSV import"' },
    { task: { projectId: 'deleted-project' }, setup: 'Runs in a deleted project' },
    { task: { model: 'openai/gpt-5' }, setup: 'Runs in the repository · openai/gpt-5' },
    { task: { model: 'openai/gpt-5', variant: 'high' }, setup: 'Runs in the repository · openai/gpt-5 (high effort)' },
    { task: { isAutoApproved: true }, setup: 'Runs in the repository · auto-approves permissions' },
    {
      task: { projectId: PROJECT.id, model: 'openai/gpt-5', variant: 'low', isAutoApproved: true },
      setup: 'Runs in the project "CSV import" · openai/gpt-5 (low effort) · auto-approves permissions',
    },
  ])('says $setup', ({ task, setup }) => {
    expect(render(describeSetup(generateScheduledTask(task), [generateProject(), PROJECT]))).toBe(setup);
  });
});

describe('chooseTaskAfterDeletion', () => {
  const [first, second] = [generateScheduledTask(), generateScheduledTask()];

  it.each([
    { deleted: 'the first task', index: 0, tasks: [first, second], next: first },
    { deleted: 'a task in the middle', index: 1, tasks: [first, second], next: second },
    { deleted: 'the last task', index: 2, tasks: [first, second], next: second },
    { deleted: 'the only task', index: 0, tasks: [], next: null },
  ])('picks the task that takes the place of $deleted, else the last one', ({ index, tasks, next }) => {
    expect(chooseTaskAfterDeletion(index, tasks)).toBe(next);
  });
});
