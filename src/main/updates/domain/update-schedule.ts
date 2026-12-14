import type { UpdateCheck } from '#shared/contract';

const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const ANSWERED_STATUSES: Array<UpdateCheck['status']> = ['up-to-date', 'available'];

export function isUpdateCheckDue(lastCheck: UpdateCheck | null, now: Date): boolean {
  if (!lastCheck || !ANSWERED_STATUSES.includes(lastCheck.status)) return true;
  return now.getTime() - Date.parse(lastCheck.checkedAt) >= UPDATE_CHECK_INTERVAL_MS;
}
