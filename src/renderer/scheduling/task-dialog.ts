import { devaim } from '#renderer/shared/api.ts';
import { buildButton, h } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import { openModal } from '#renderer/shared/modal.ts';
import { loadModelsInto } from '#renderer/shared/model-catalog.ts';
import { createModelPicker } from '#renderer/shared/model-picker.ts';
import type { Project, Schedule, TaskFields, TaskView } from '#shared/contract';
import { WEEK_DAYS } from './schedule-format.ts';

const DEFAULT_SCHEDULE: Schedule = { kind: 'weekly', days: [1], time: '12:00' };

export function openTaskDialog({ task, projects }: { task: TaskView | null; projects: Project[] }): Promise<TaskView | null> {
  return openModal<TaskView>(task ? t('scheduling.taskDialog.editTitle') : t('scheduling.taskDialog.newTitle'), (close) => {
    const schedule = task?.schedule ?? DEFAULT_SCHEDULE;
    const nameInput = h('input', {
      id: 'task-name',
      class: 'input',
      type: 'text',
      required: true,
      value: task?.name ?? '',
      placeholder: t('scheduling.taskDialog.namePlaceholder'),
    });
    const promptInput = h('textarea', {
      id: 'task-prompt',
      class: 'input textarea',
      required: true,
      rows: '5',
      placeholder: t('scheduling.taskDialog.promptPlaceholder'),
    });
    promptInput.value = task?.prompt ?? '';
    const directorySelect = h(
      'select',
      { id: 'task-directory', class: 'select' },
      h('option', { value: '' }, t('scheduling.taskDialog.repository')),
      projects.map((project) => h('option', { value: project.id }, t('scheduling.taskDialog.project', { title: project.issue.title }))),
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
        { class: 'day-row', role: 'group', 'aria-label': t('scheduling.taskDialog.days') },
        dayInputs.map(({ input, label }) => h('label', { class: 'day-option' }, input, h('span', {}, label.slice(0, 3)))),
      ),
      h(
        'label',
        { class: 'field-inline', for: 'task-time' },
        h('span', { class: 'field-inline-label' }, t('scheduling.taskDialog.at')),
        timeInput,
      ),
    );
    const onceFields = h(
      'div',
      { class: 'schedule-fields' },
      h(
        'label',
        { class: 'field-inline', for: 'task-once' },
        h('span', { class: 'field-inline-label' }, t('scheduling.taskDialog.date')),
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
      h('h2', { class: 'dialog-title' }, task ? t('scheduling.taskDialog.editTitle') : t('scheduling.taskDialog.newTitle')),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'task-name' }, t('common.name')), nameInput),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field-label', for: 'task-prompt' }, t('scheduling.taskDialog.prompt')),
        promptInput,
      ),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field-label', for: 'task-directory' }, t('scheduling.taskDialog.runIn')),
        directorySelect,
      ),
      h(
        'fieldset',
        { class: 'field' },
        h('legend', { class: 'field-label' }, t('scheduling.taskDialog.when')),
        h(
          'div',
          { class: 'radio-row' },
          h('label', { class: 'radio-option' }, weeklyRadio, t('scheduling.taskDialog.everyWeek')),
          h('label', { class: 'radio-option' }, onceRadio, t('scheduling.taskDialog.once')),
        ),
        weeklyFields,
        onceFields,
      ),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, t('common.agent')), modelPicker.element),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'checkbox-option', for: 'task-auto-approve' }, autoApproveInput, t('scheduling.taskDialog.autoApprove')),
        h('p', { class: 'field-hint' }, t('scheduling.taskDialog.autoApproveHint')),
      ),
      errorArea,
      h(
        'div',
        { class: 'dialog-footer' },
        buildButton(t('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' }),
        buildButton(task ? t('common.save') : t('scheduling.taskDialog.create'), () => {}, {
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
        if (!onceInput.value) throw new Error(t('scheduling.taskDialog.missingDateTime'));
        return { kind: 'once', at: onceInput.value };
      }
      const days = dayInputs.filter(({ input }) => input.checked).map(({ value }) => value);
      if (days.length === 0) throw new Error(t('scheduling.taskDialog.missingDay'));
      if (!timeInput.value) throw new Error(t('scheduling.taskDialog.missingTime'));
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
        close(task ? await devaim.updateTask(task.id, fields) : await devaim.createTask(fields));
      } catch (error) {
        errorArea.textContent = formatError(error);
        errorArea.hidden = false;
      }
    }
  });
}
