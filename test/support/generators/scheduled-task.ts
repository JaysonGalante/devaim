import type { ScheduledTask, TaskView } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateScheduledTask(overrides: Partial<ScheduledTask> = {}): ScheduledTask {
  const number = generateNumber();
  return {
    id: `task-${number}`,
    name: `Task ${number}`,
    prompt: `Prompt ${number}`,
    schedule: { kind: 'weekly', days: [1], time: '12:00' },
    projectId: null,
    model: null,
    variant: null,
    isAutoApproved: false,
    isEnabled: true,
    createdAt: '2026-12-01T09:00:00.000Z',
    lastScheduledFor: null,
    lastRun: null,
    ...overrides,
  };
}

// A task as the main process gives it to the window, with its next run.
export function generateTaskView(overrides: Partial<TaskView> = {}): TaskView {
  return { ...generateScheduledTask(), nextRunAt: '2026-12-21T12:00:00.000Z', ...overrides };
}
