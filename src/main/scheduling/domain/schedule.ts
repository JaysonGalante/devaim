import type { Schedule } from '../../../shared/contract/scheduling.ts';

const DAYS_TO_SCAN = 8;

export function computeNextRunAt(schedule: Schedule, after: Date): Date | null {
  if (schedule.kind === 'once') {
    const runAt = new Date(schedule.at);
    return runAt > after ? runAt : null;
  }
  if (schedule.days.length === 0) return null;
  const [hours = 0, minutes = 0] = schedule.time.split(':').map(Number);
  for (let dayOffset = 0; dayOffset < DAYS_TO_SCAN; dayOffset += 1) {
    const candidate = new Date(after);
    candidate.setDate(after.getDate() + dayOffset);
    candidate.setHours(hours, minutes, 0, 0);
    if (candidate > after && schedule.days.includes(candidate.getDay())) return candidate;
  }
  return null;
}

export function computeLatestDueRunAt(schedule: Schedule, { after, now }: { after: Date; now: Date }): Date | null {
  let latestDueRunAt: Date | null = null;
  let candidate = computeNextRunAt(schedule, after);
  while (candidate && candidate <= now) {
    latestDueRunAt = candidate;
    candidate = computeNextRunAt(schedule, candidate);
  }
  return latestDueRunAt;
}
