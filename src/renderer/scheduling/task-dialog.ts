import { createTask, updateTask } from '#renderer/scheduling/index.ts';
import { buildButton, h, setText } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { openModal } from '#renderer/shared/modal.ts';
import { loadModelsInto } from '#renderer/shared/model-catalog.ts';
import { createModelPicker } from '#renderer/shared/model-picker.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { Project, Schedule, TaskFields, TaskView } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { WEEK_DAYS } from './schedule-format.ts';

const DEFAULT_SCHEDULE: Schedule = { kind: 'weekly', days: [1], time: '12:00' };

export function openTaskDialog({ task, projects }: { task: TaskView | null; projects: Project[] }): Promise<TaskView | null> {
  return openModal<TaskView>(task ? text('scheduling.taskDialog.editTitle') : text('scheduling.taskDialog.newTitle'), (close) => {
    const schedule = task?.schedule ?? DEFAULT_SCHEDULE;
    const nameInput = h('input', {
      id: 'task-name',
      class: 'input',
      type: 'text',
      required: true,
      value: task?.name ?? '',
      placeholder: text('scheduling.taskDialog.namePlaceholder'),
    });
    const promptInput = h('textarea', {
      id: 'task-prompt',
      class: 'input textarea',
      required: true,
      rows: '5',
      placeholder: text('scheduling.taskDialog.promptPlaceholder'),
    });
    promptInput.value = task?.prompt ?? '';
    const directorySelect = h(
      'select',
      { id: 'task-directory', class: 'select' },
      h('option', { value: '' }, text('scheduling.taskDialog.repository')),
      projects.map((project) => h('option', { value: project.id }, text('scheduling.taskDialog.project', { title: project.issue.title }))),
    );
    directorySelect.value = task?.projectId ?? '';
    const weeklyRadio = h('input', {
      type: 'radio',
      name: 'schedule-kind',
      value: 'weekly',
      checked: schedule.kind === 'weekly',
      onChange: renderScheduleFields,
    });
    const onceRadio = h('input', {
      type: 'radio',
      name: 'schedule-kind',
      value: 'once',
      checked: schedule.kind === 'once',
      onChange: renderScheduleFields,
    });
    const dayInputs = WEEK_DAYS.map((day) => ({
      ...day,
      input: h('input', { type: 'checkbox', checked: schedule.kind === 'weekly' && schedule.days.includes(day.value) }),
    }));
    const timeInput = h('input', {
      id: 'task-time',
      class: 'input input-narrow',
      type: 'time',
      value: schedule.kind === 'weekly' ? schedule.time : '12:00',
    });
    const onceInput = h('input', {
      id: 'task-once',
      class: 'input input-narrow',
      type: 'datetime-local',
      value: schedule.kind === 'once' ? schedule.at : '',
    });
    const weeklyFields = h(
      'div',
      { class: 'schedule-fields' },
      h(
        'div',
        { class: 'day-row', role: 'group', 'aria-label': text('scheduling.taskDialog.days') },
        dayInputs.map(({ input, shortLabel }) => h('label', { class: 'day-option' }, input, h('span', {}, shortLabel))),
      ),
      h(
        'label',
        { class: 'field-inline', for: 'task-time' },
        h('span', { class: 'field-inline-label' }, text('scheduling.taskDialog.at')),
        timeInput,
      ),
    );
    const onceFields = h(
      'div',
      { class: 'schedule-fields' },
      h(
        'label',
        { class: 'field-inline', for: 'task-once' },
        h('span', { class: 'field-inline-label' }, text('scheduling.taskDialog.date')),
        onceInput,
      ),
    );
    const modelPicker = createModelPicker({ model: task?.model ?? null, variant: task?.variant ?? null });
    const autoApproveInput = h('input', { id: 'task-auto-approve', type: 'checkbox', checked: Boolean(task?.isAutoApproved) });
    const errorArea = h('p', { class: 'form-error', role: 'alert', hidden: true });
    loadModelsInto(modelPicker);
    renderScheduleFields();

    return h(
      'form',
      { class: 'dialog-form', onSubmit: save },
      h('h2', { class: 'dialog-title' }, task ? text('scheduling.taskDialog.editTitle') : text('scheduling.taskDialog.newTitle')),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'task-name' }, text('common.name')), nameInput),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field-label', for: 'task-prompt' }, text('scheduling.taskDialog.prompt')),
        promptInput,
      ),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field-label', for: 'task-directory' }, text('scheduling.taskDialog.runIn')),
        directorySelect,
      ),
      h(
        'fieldset',
        { class: 'field' },
        h('legend', { class: 'field-label' }, text('scheduling.taskDialog.when')),
        h(
          'div',
          { class: 'radio-row' },
          h('label', { class: 'radio-option' }, weeklyRadio, text('scheduling.taskDialog.everyWeek')),
          h('label', { class: 'radio-option' }, onceRadio, text('scheduling.taskDialog.once')),
        ),
        weeklyFields,
        onceFields,
      ),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, text('common.agent')), modelPicker.element),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'checkbox-option', for: 'task-auto-approve' }, autoApproveInput, text('scheduling.taskDialog.autoApprove')),
        h('p', { class: 'field-hint' }, text('scheduling.taskDialog.autoApproveHint')),
      ),
      errorArea,
      h(
        'div',
        { class: 'dialog-footer' },
        buildButton(text('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' }),
        buildButton(task ? text('common.save') : text('scheduling.taskDialog.create'), () => {}, {
          variant: 'primary',
          size: 'regular',
          type: 'submit',
        }),
      ),
    );

    function renderScheduleFields(): void {
      weeklyFields.hidden = !weeklyRadio.checked;
      onceFields.hidden = !onceRadio.checked;
    }

    function buildSchedule(): Schedule {
      if (onceRadio.checked) {
        if (!onceInput.value) throw new UserFacingError('scheduling.taskDialog.missingDateTime');
        return { kind: 'once', at: onceInput.value };
      }
      const days = dayInputs.filter(({ input }) => input.checked).map(({ value }) => value);
      if (days.length === 0) throw new UserFacingError('scheduling.taskDialog.missingDay');
      if (!timeInput.value) throw new UserFacingError('scheduling.taskDialog.missingTime');
      return { kind: 'weekly', days, time: timeInput.value };
    }

    async function save(event: Event): Promise<void> {
      event.preventDefault();
      errorArea.hidden = true;
      try {
        const fields: TaskFields = {
          name: nameInput.value.trim(),
          prompt: promptInput.value.trim(),
          projectId: directorySelect.value || null,
          schedule: buildSchedule(),
          ...modelPicker.getValue(),
          isAutoApproved: autoApproveInput.checked,
          isEnabled: task?.isEnabled ?? true,
        };
        close(task ? await updateTask(windowData(), task.id, fields) : await createTask(windowData(), fields));
      } catch (error) {
        setText(errorArea, formatError(error));
        errorArea.hidden = false;
      }
    }
  });
}
