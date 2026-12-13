import type { Project } from '../../shared/contract/projects.ts';
import type { Schedule, TaskFields, TaskView } from '../../shared/contract/scheduling.ts';
import { devaim } from '../shared/api.ts';
import { buildButton, h } from '../shared/dom.ts';
import { formatError } from '../shared/format.ts';
import { t } from '../shared/i18n.ts';
import { openModal } from '../shared/modal.ts';
import { loadModelsInto } from '../shared/model-catalog.ts';
import { createModelPicker } from '../shared/model-picker.ts';
import { WEEK_DAYS } from './schedule-format.ts';

const DEFAULT_SCHEDULE: Schedule = { kind: 'weekly', days: [1], time: '12:00' };

export function openTaskDialog({ task, projects }: { task: TaskView | null; projects: Project[] }): Promise<TaskView | null> {
  return openModal<TaskView>(task ? t('Edit the scheduled task') : t('New scheduled task'), (close) => {
    const schedule = task?.schedule ?? DEFAULT_SCHEDULE;
    const nameInput = h('input', {
      id: 'task-name',
      class: 'input',
      type: 'text',
      required: true,
      value: task?.name ?? '',
      placeholder: t('Monday release'),
    });
    const promptInput = h('textarea', {
      id: 'task-prompt',
      class: 'input textarea',
      required: true,
      rows: '5',
      placeholder: t('What the agent must do, step by step.'),
    });
    promptInput.value = task?.prompt ?? '';
    const directorySelect = h(
      'select',
      { id: 'task-directory', class: 'select' },
      h('option', { value: '' }, t('The repository')),
      projects.map((project) => h('option', { value: project.id }, t('Project: {title}', { title: project.issue.title }))),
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
        { class: 'day-row', role: 'group', 'aria-label': t('Days') },
        dayInputs.map(({ input, label }) => h('label', { class: 'day-option' }, input, h('span', {}, label.slice(0, 3)))),
      ),
      h('label', { class: 'field-inline', for: 'task-time' }, h('span', { class: 'field-inline-label' }, t('At')), timeInput),
    );
    const onceFields = h(
      'div',
      { class: 'schedule-fields' },
      h('label', { class: 'field-inline', for: 'task-once' }, h('span', { class: 'field-inline-label' }, t('Date')), onceInput),
    );
    const modelPicker = createModelPicker({ model: task?.model ?? null, variant: task?.variant ?? null });
    const autoApproveInput = h('input', { id: 'task-auto-approve', type: 'checkbox', checked: Boolean(task?.isAutoApproved) });
    const errorArea = h('p', { class: 'form-error', role: 'alert', hidden: true });
    loadModelsInto(modelPicker);
    renderScheduleFields();

    return h(
      'form',
      { class: 'dialog-form', onSubmit: save },
      h('h2', { class: 'dialog-title' }, task ? t('Edit the scheduled task') : t('New scheduled task')),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'task-name' }, t('Name')), nameInput),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'task-prompt' }, t('Prompt')), promptInput),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'task-directory' }, t('Run in')), directorySelect),
      h(
        'fieldset',
        { class: 'field' },
        h('legend', { class: 'field-label' }, t('When')),
        h(
          'div',
          { class: 'radio-row' },
          h('label', { class: 'radio-option' }, weeklyRadio, t('Every week')),
          h('label', { class: 'radio-option' }, onceRadio, t('Once')),
        ),
        weeklyFields,
        onceFields,
      ),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, t('Agent')), modelPicker.element),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'checkbox-option', for: 'task-auto-approve' }, autoApproveInput, t('Auto-approve tool permissions')),
        h(
          'p',
          { class: 'field-hint' },
          t(
            'A scheduled run cannot ask you. Without this, the agent stops at the first command that needs your approval. Only turn it on for prompts you trust.',
          ),
        ),
      ),
      errorArea,
      h(
        'div',
        { class: 'dialog-footer' },
        buildButton(t('Cancel'), () => close(null), { variant: 'quiet', size: 'regular' }),
        buildButton(task ? t('Save') : t('Create task'), () => {}, { variant: 'primary', size: 'regular', type: 'submit' }),
      ),
    );

    function renderScheduleFields(): void {
      weeklyFields.hidden = !weeklyRadio.checked;
      onceFields.hidden = !onceRadio.checked;
    }

    function buildSchedule(): Schedule {
      if (onceRadio.checked) {
        if (!onceInput.value) throw new Error(t('Pick the date and time of the run.'));
        return { kind: 'once', at: onceInput.value };
      }
      const days = dayInputs.filter(({ input }) => input.checked).map(({ value }) => value);
      if (days.length === 0) throw new Error(t('Pick at least one day.'));
      if (!timeInput.value) throw new Error(t('Pick the time of the run.'));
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
