import { formatDateTime } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import type { Schedule } from '#shared/contract';

export const WEEK_DAYS = [
  { value: 1, label: t('scheduling.schedule.monday') },
  { value: 2, label: t('scheduling.schedule.tuesday') },
  { value: 3, label: t('scheduling.schedule.wednesday') },
  { value: 4, label: t('scheduling.schedule.thursday') },
  { value: 5, label: t('scheduling.schedule.friday') },
  { value: 6, label: t('scheduling.schedule.saturday') },
  { value: 0, label: t('scheduling.schedule.sunday') },
];
const WORKING_DAYS = [1, 2, 3, 4, 5];

export function describeSchedule(schedule: Schedule): string {
  if (schedule.kind === 'once') return t('scheduling.schedule.once', { date: formatDateTime(schedule.at) });
  const days = WEEK_DAYS.filter((day) => schedule.days.includes(day.value));
  if (days.length === WEEK_DAYS.length) return t('scheduling.schedule.daily', { time: schedule.time });
  if (days.length === WORKING_DAYS.length && WORKING_DAYS.every((day) => schedule.days.includes(day)))
    return t('scheduling.schedule.workingDays', { time: schedule.time });
  return t('scheduling.schedule.weekly', { days: days.map((day) => day.label).join(', '), time: schedule.time });
}
