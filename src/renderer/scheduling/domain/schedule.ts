import type { Schedule } from '#shared/contract';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';

// The days of a week, from Monday, by their number in a Date.
export const WEEK_DAYS: ReadonlyArray<{ readonly value: number; readonly label: Text; readonly shortLabel: Text }> = [
  { value: 1, label: text('scheduling.schedule.monday'), shortLabel: text('scheduling.schedule.mondayShort') },
  { value: 2, label: text('scheduling.schedule.tuesday'), shortLabel: text('scheduling.schedule.tuesdayShort') },
  { value: 3, label: text('scheduling.schedule.wednesday'), shortLabel: text('scheduling.schedule.wednesdayShort') },
  { value: 4, label: text('scheduling.schedule.thursday'), shortLabel: text('scheduling.schedule.thursdayShort') },
  { value: 5, label: text('scheduling.schedule.friday'), shortLabel: text('scheduling.schedule.fridayShort') },
  { value: 6, label: text('scheduling.schedule.saturday'), shortLabel: text('scheduling.schedule.saturdayShort') },
  { value: 0, label: text('scheduling.schedule.sunday'), shortLabel: text('scheduling.schedule.sundayShort') },
];
const WORKING_DAYS = [1, 2, 3, 4, 5];

// When a task runs, in one line, such as "Every Monday, Thursday at 12:00". formatDate writes the date of a task that
// runs once in the language of the window.
export function describeSchedule(schedule: Schedule, formatDate: (date: string) => string): Text {
  if (schedule.kind === 'once') return text('scheduling.schedule.once', { date: formatDate(schedule.at) });
  const { time } = schedule;
  const days = WEEK_DAYS.filter(({ value }) => schedule.days.includes(value));
  if (days.length === WEEK_DAYS.length) return text('scheduling.schedule.daily', { time });
  if (days.length === WORKING_DAYS.length && days.every(({ value }) => WORKING_DAYS.includes(value)))
    return text('scheduling.schedule.workingDays', { time });
  const labels = joinTexts(
    days.map(({ label }) => label),
    ', ',
  );
  return text('scheduling.schedule.weekly', { days: labels, time });
}
