import { formatDateTime } from '#renderer/shared/format.ts';
import type { Schedule } from '#shared/contract';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';

export const WEEK_DAYS = [
  { value: 1, label: text('scheduling.schedule.monday'), shortLabel: text('scheduling.schedule.mondayShort') },
  { value: 2, label: text('scheduling.schedule.tuesday'), shortLabel: text('scheduling.schedule.tuesdayShort') },
  { value: 3, label: text('scheduling.schedule.wednesday'), shortLabel: text('scheduling.schedule.wednesdayShort') },
  { value: 4, label: text('scheduling.schedule.thursday'), shortLabel: text('scheduling.schedule.thursdayShort') },
  { value: 5, label: text('scheduling.schedule.friday'), shortLabel: text('scheduling.schedule.fridayShort') },
  { value: 6, label: text('scheduling.schedule.saturday'), shortLabel: text('scheduling.schedule.saturdayShort') },
  { value: 0, label: text('scheduling.schedule.sunday'), shortLabel: text('scheduling.schedule.sundayShort') },
];
const WORKING_DAYS = [1, 2, 3, 4, 5];

export function describeSchedule(schedule: Schedule): Text {
  if (schedule.kind === 'once') return text('scheduling.schedule.once', { date: formatDateTime(schedule.at) });
  const days = WEEK_DAYS.filter((day) => schedule.days.includes(day.value));
  if (days.length === WEEK_DAYS.length) return text('scheduling.schedule.daily', { time: schedule.time });
  if (days.length === WORKING_DAYS.length && WORKING_DAYS.every((day) => schedule.days.includes(day)))
    return text('scheduling.schedule.workingDays', { time: schedule.time });
  return text('scheduling.schedule.weekly', {
    days: joinTexts(
      days.map((day) => day.label),
      ', ',
    ),
    time: schedule.time,
  });
}
