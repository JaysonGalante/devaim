import { describeChecks } from '#renderer/git/index.ts';
import { formatDuration, formatRelativeTime } from '#renderer/shared/i18n/index.ts';
import { UnreachableCaseError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';
import { describeStatus } from '../domain/describe-status.ts';
import type { LiveStatus } from '../domain/live-status.ts';
import type { RowWords } from '../domain/overview-row.ts';

// The words of a row of the Overview, in the language, at this moment.
export function describeRow(status: LiveStatus, language: Language, now: number): RowWords {
  const { label } = describeStatus(status);
  const describeAge = (date: string | null) => (date === null ? null : formatRelativeTime(date, language, now, 'short'));
  switch (status.kind) {
    case 'working':
      return { pill: joinWords(label, status.since === null ? null : formatDuration(status.since, language, now)), detail: null };
    case 'agent-failed':
    case 'agent-finished':
      return { pill: joinWords(label, describeAge(status.endedAt)), detail: null };
    case 'in-review':
      return { pill: label, detail: describeChecks(status.pullRequest.checks)?.label ?? null };
    case 'merged':
    case 'pages-copied': {
      const age = describeAge(status.idleSince);
      return { pill: label, detail: age && joinWords(text('overview.status.idle'), age) };
    }
    case 'idle':
      return { pill: label, detail: describeAge(status.idleSince) };
    case 'setup-failed':
    case 'waiting-for-user':
    case 'checks-failed':
    case 'changes-requested':
    case 'fix-to-pick':
    case 'open-questions':
    case 'setting-up':
      return { pill: label, detail: null };
    default:
      throw new UnreachableCaseError(status);
  }
}

function joinWords(words: Text, time: Text | null): Text {
  return time ? joinTexts([words, time], ' · ') : words;
}
