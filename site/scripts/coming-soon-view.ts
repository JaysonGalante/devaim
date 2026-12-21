// What Coming soon shows of its data: the state of an issue, the labels of a feature, and the filters.
import type { ComingSoonPhase, ComingSoonRow } from './coming-soon-data.ts';
import type { ComingSoonIssue } from './github.ts';

export interface ComingSoonFilters {
  // 'all', or the id of a phase, such as 'next'.
  phase: string;
  // 'all', or a label, such as 'accessibility'.
  label: string;
  isOnlyWithMockups: boolean;
}

export type StatusTone = 'neutral' | 'tip' | 'info' | 'warning';

const PRIORITY = /^P\d$/;
const STATUS_TONES: Record<string, StatusTone> = {
  'In progress': 'tip',
  'In review': 'info',
  'On hold': 'warning',
  Inbox: 'neutral',
  Completed: 'tip',
};

// The labels of a feature, from all its issues; the priorities (P1, P2, P3) are not labels to filter on.
export function listLabels(row: ComingSoonRow): string[] {
  return [...new Set(row.issues.flatMap((issue) => issue.labels.filter((label) => !PRIORITY.test(label))))];
}

// Whether any issue of a feature has images in its body.
export function hasImages(row: ComingSoonRow): boolean {
  return row.issues.some((issue) => issue.images.length > 0);
}

// The state an issue shows: Done or Not planned once closed, else its status on the board, or Open without the board.
export function describeStatus(issue: Pick<ComingSoonIssue, 'state' | 'stateReason' | 'status'>): { text: string; tone: StatusTone } {
  if (issue.state === 'CLOSED')
    return issue.stateReason === 'COMPLETED' ? { text: 'Done', tone: 'tip' } : { text: 'Not planned', tone: 'neutral' };
  if (issue.status === undefined) return { text: 'Open', tone: 'neutral' };
  return { text: issue.status, tone: STATUS_TONES[issue.status] ?? 'neutral' };
}

// The phases and their features that the filters keep; a phase with no feature left is dropped.
export function filterPhases(
  phases: readonly ComingSoonPhase[],
  { phase, label, isOnlyWithMockups }: ComingSoonFilters,
): ComingSoonPhase[] {
  return phases
    .filter((item) => phase === 'all' || item.id === phase)
    .map((item) => ({
      ...item,
      rows: item.rows.filter((row) => (label === 'all' || listLabels(row).includes(label)) && (!isOnlyWithMockups || hasImages(row))),
    }))
    .filter((item) => item.rows.length > 0);
}
