import { devaim } from '#renderer/shared/api.ts';
import { type Tone, buildButton, buildCard, buildPill, buildViewHeader, h, setChildren } from '#renderer/shared/dom.ts';
import { formatDateTime, formatError, formatRelativeTime } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import { fetchModels, onModelsChanged } from '#renderer/shared/model-catalog.ts';
import type { View } from '#renderer/shared/sectioned-view.ts';
import { describeTurnedOffModel } from '#renderer/shared/turned-off-model.ts';
import type { ModelList, Project, TaskRunStatus, TaskView } from '#shared/contract';
import { describeSchedule } from './schedule-format.ts';
import { openTaskDialog } from './task-dialog.ts';

const RUN_STATUS_TONES: Record<TaskRunStatus, Tone> = {
  running: 'accent',
  succeeded: 'success',
  failed: 'danger',
  missed: 'warning',
  interrupted: 'warning',
  stopped: 'neutral',
};
const RELATIVE_TIME_REFRESH_MS = 60 * 1000;
const ANSI_ESCAPE = /\u001b\[[0-9;?]*[A-Za-z]/g;

export function createScheduledTasksView({ getProjects }: { getProjects(): Project[] }): View {
  let tasks: TaskView[] = [];
  let modelList: ModelList | null = null;
  let logTaskId: string | null = null;
  const startingTaskIds = new Set<string>();
  const list = h('div', { class: 'task-list' });
  const errorArea = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const logTitle = h('span');
  const logView = h('pre', { class: 'log-view', tabindex: '0', 'aria-label': t('scheduling.tasks.logLabel') });
  const logCard = buildCard(
    { title: logTitle, actions: [buildButton(t('common.close'), () => (logCard.hidden = true), { variant: 'quiet' })] },
    logView,
  );
  logCard.hidden = true;
  const element = h(
    'section',
    { class: 'tasks-view', hidden: true },
    buildViewHeader({
      title: t('common.scheduledTasks'),
      description: t('scheduling.tasks.description'),
      actions: [buildButton(t('scheduling.tasks.newTask'), () => editTask(null), { variant: 'primary', size: 'regular' })],
    }),
    h('div', { class: 'panel-scroll tasks-body' }, errorArea, list, logCard),
  );
  devaim.onTaskUpdated(upsertTask);
  onModelsChanged(loadModelList);
  setInterval(() => {
    if (!element.hidden) render();
  }, RELATIVE_TIME_REFRESH_MS);

  return {
    element,
    show() {
      element.hidden = false;
      devaim.listTasks().then((loadedTasks) => {
        tasks = loadedTasks;
        render();
      });
      fetchModels()
        .then(loadModelList)
        .catch(() => {});
    },
    hide() {
      element.hidden = true;
    },
  };

  function loadModelList(nextModelList: ModelList): void {
    modelList = nextModelList;
    if (tasks.length > 0) render();
  }

  function upsertTask(task: TaskView): void {
    tasks = tasks.some((candidate) => candidate.id === task.id)
      ? tasks.map((candidate) => (candidate.id === task.id ? task : candidate))
      : [...tasks, task];
    render();
    if (task.id === logTaskId && task.lastRun?.status !== 'running') showLog(task);
  }

  function render(): void {
    setChildren(list, tasks.length === 0 ? h('p', { class: 'empty-state' }, t('scheduling.tasks.empty')) : tasks.map(buildTaskCard));
  }

  function buildTaskCard(task: TaskView): HTMLElement {
    const project = getProjects().find((candidate) => candidate.id === task.projectId);
    const { lastRun } = task;
    const location = project
      ? t('scheduling.tasks.runsInProject', { title: project.issue.title })
      : task.projectId
        ? t('scheduling.tasks.runsInDeletedProject')
        : t('scheduling.tasks.runsInRepository');
    return h(
      'article',
      { class: `card task-card${task.isEnabled ? '' : ' is-paused'}` },
      h(
        'div',
        { class: 'task-main' },
        h('h3', { class: 'card-title' }, task.name, task.isEnabled ? null : buildPill(t('scheduling.tasks.paused'))),
        h('p', {}, describeSchedule(task.schedule)),
        h(
          'p',
          { class: 'muted' },
          location,
          task.model ? ` · ${task.model}${task.variant ? ` (${t('scheduling.tasks.effort', { variant: task.variant })})` : ''}` : '',
          task.isAutoApproved ? ` · ${t('scheduling.tasks.autoApproves')}` : '',
        ),
        buildTurnedOffWarning(task),
      ),
      h(
        'dl',
        { class: 'task-facts' },
        h('dt', {}, t('scheduling.tasks.nextRun')),
        h(
          'dd',
          {},
          task.nextRunAt ? `${formatDateTime(task.nextRunAt)} (${formatRelativeTime(task.nextRunAt)})` : t('scheduling.tasks.none'),
        ),
        h('dt', {}, t('scheduling.tasks.lastRun')),
        h(
          'dd',
          {},
          lastRun
            ? [
                buildPill(describeRunStatus(lastRun.status), RUN_STATUS_TONES[lastRun.status]),
                ` ${formatRelativeTime(lastRun.startedAt ?? lastRun.scheduledFor ?? '')}`,
              ]
            : t('scheduling.tasks.never'),
        ),
      ),
      h(
        'div',
        { class: 'task-actions' },
        buildButton(t('scheduling.tasks.runNow'), () => runNow(task), {
          disabled: lastRun?.status === 'running' || startingTaskIds.has(task.id),
        }),
        buildButton(
          task.isEnabled ? t('scheduling.tasks.pause') : t('scheduling.tasks.resume'),
          () => perform(async () => upsertTask(await devaim.updateTask(task.id, { isEnabled: !task.isEnabled }))),
          { variant: 'quiet' },
        ),
        buildButton(t('common.edit'), () => editTask(task), { variant: 'quiet' }),
        buildButton(t('scheduling.tasks.log'), () => showLog(task), { variant: 'quiet', disabled: !lastRun?.logPath }),
        buildButton(t('common.delete'), () => perform(() => deleteTask(task)), { variant: 'danger-quiet' }),
      ),
    );
  }

  function buildTurnedOffWarning(task: TaskView): HTMLParagraphElement | null {
    const warning = task.model && modelList ? describeTurnedOffModel(task.model, modelList) : null;
    return warning ? h('p', { class: 'model-warning' }, warning) : null;
  }

  async function runNow(task: TaskView): Promise<void> {
    startingTaskIds.add(task.id);
    render();
    await perform(async () => {
      await devaim.runTask(task.id);
      logTaskId = task.id;
    });
    startingTaskIds.delete(task.id);
    render();
  }

  async function editTask(task: TaskView | null): Promise<void> {
    const savedTask = await openTaskDialog({ task, projects: getProjects() });
    if (savedTask) upsertTask(savedTask);
  }

  async function deleteTask(task: TaskView): Promise<void> {
    if (!(await devaim.deleteTask(task.id))) return;
    tasks = tasks.filter((candidate) => candidate.id !== task.id);
    if (logTaskId === task.id) logCard.hidden = true;
    render();
  }

  async function showLog(task: TaskView): Promise<void> {
    logTaskId = task.id;
    const log = await devaim.readTaskLog(task.id);
    logTitle.textContent = t('scheduling.tasks.lastRunTitle', { name: task.name });
    logView.textContent = log === null ? t('scheduling.tasks.noLog') : log.replace(ANSI_ESCAPE, '');
    logCard.hidden = false;
  }

  async function perform(action: () => Promise<void>): Promise<void> {
    errorArea.hidden = true;
    try {
      await action();
    } catch (error) {
      errorArea.textContent = formatError(error);
      errorArea.hidden = false;
    }
  }
}

function describeRunStatus(status: TaskRunStatus): string {
  switch (status) {
    case 'running':
      return t('common.running');
    case 'succeeded':
      return t('scheduling.tasks.succeeded');
    case 'failed':
      return t('scheduling.tasks.failed');
    case 'missed':
      return t('scheduling.tasks.missed');
    case 'interrupted':
      return t('scheduling.tasks.interrupted');
    case 'stopped':
      return t('scheduling.tasks.stopped');
  }
}
