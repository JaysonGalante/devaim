import type { Schedule } from '../../shared/contract/scheduling.ts';
import { formatDateTime } from '../shared/format.ts';
import { t } from '../shared/i18n.ts';

export const WEEK_DAYS = [
  { value: 1, label: t('Monday') },
  { value: 2, label: t('Tuesday') },
  { value: 3, label: t('Wednesday') },
  { value: 4, label: t('Thursday') },
  { value: 5, label: t('Friday') },
  { value: 6, label: t('Saturday') },
  { value: 0, label: t('Sunday') },
];
const WORKING_DAYS = [1, 2, 3, 4, 5];

export function describeSchedule(schedule: Schedule): string {
  if (schedule.kind === 'once') return t('Once, {date}', { date: formatDateTime(schedule.at) });
  const days = WEEK_DAYS.filter((day) => schedule.days.includes(day.value));
  if (days.length === WEEK_DAYS.length) return t('Every day at {time}', { time: schedule.time });
  if (days.length === WORKING_DAYS.length && WORKING_DAYS.every((day) => schedule.days.includes(day)))
    return t('Every working day at {time}', { time: schedule.time });
  return t('Every {days} at {time}', { days: days.map((day) => day.label).join(', '), time: schedule.time });
}
