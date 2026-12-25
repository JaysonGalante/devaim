import { type Text, rawText, text } from '#shared/i18n/text.ts';
import type { Question, Spec, SpecStatus } from './dri-status.ts';

// A line of a list of the dashboard: its mark, its title, and what the agent adds to it, null when it adds nothing.
export interface CheckItem {
  readonly key: string;
  readonly mark: Mark;
  readonly title: Text;
  readonly detail: Text | null;
}

interface Mark {
  readonly symbol: string;
  readonly tone: 'success' | 'warning' | 'danger';
  // What the mark says, null when the title of its list says it already.
  readonly meaning: Text | null;
}

const SPEC_MARKS: Record<SpecStatus, Mark> = {
  filled: { symbol: '✓', tone: 'success', meaning: text('dri.dashboard.filled') },
  partial: { symbol: '◐', tone: 'warning', meaning: text('dri.dashboard.partial') },
  missing: { symbol: '○', tone: 'danger', meaning: text('dri.dashboard.missing') },
};
const OPEN_MARK: Mark = { symbol: '?', tone: 'warning', meaning: null };
const ANSWERED_MARK: Mark = { symbol: '✓', tone: 'success', meaning: null };

export function describeSpec({ key, title, status, source }: Spec): CheckItem {
  return {
    key,
    mark: SPEC_MARKS[status],
    title: title ? rawText(title) : text('dri.dashboard.untitledSpec'),
    detail: source ? rawText(source) : null,
  };
}

export function describeQuestion({ key, question, owner, isAnswered, answer }: Question): CheckItem {
  const title = rawText(question);
  return isAnswered
    ? { key, mark: ANSWERED_MARK, title, detail: answer ? rawText(answer) : null }
    : { key, mark: OPEN_MARK, title, detail: owner ? text('dri.dashboard.askOwner', { owner }) : null };
}
