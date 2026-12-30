export type Schedule = { kind: 'weekly'; days: number[]; time: string } | { kind: 'once'; at: string };

export type TaskRunStatus = 'running' | 'succeeded' | 'failed' | 'missed' | 'interrupted' | 'stopped';

export type TaskStopCause = 'quit' | 'project-deletion' | 'project-move' | 'task-deletion';

export interface TaskRun {
  status: TaskRunStatus;
  startedAt?: string;
  finishedAt?: string;
  scheduledFor?: string;
  exitCode?: number | null;
  logPath?: string;
  stopCause?: TaskStopCause;
}

export interface TaskFields {
  name: string;
  prompt: string;
  schedule: Schedule;
  projectId: string | null;
  model: string | null;
  variant: string | null;
  isAutoApproved: boolean;
  isEnabled: boolean;
}

export interface ScheduledTask extends TaskFields {
  id: string;
  createdAt: string;
  lastScheduledFor: string | null;
  lastRun: TaskRun | null;
}

export interface TaskView extends ScheduledTask {
  nextRunAt: string | null;
}
