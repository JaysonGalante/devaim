import type { IssueSummary } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { type Text, type TranslatableText, rawText, text } from '#shared/i18n/text.ts';
import { getLanguage } from './i18n.ts';
import { formatFileSize as formatFileSizeIn } from './i18n/file-size.ts';
import { formatRelativeTime as formatRelativeTimeIn } from './i18n/relative-time.ts';

export function formatError(error: unknown): TranslatableText {
  return describeError(error);
}

// The language comes with the window data, which index.ts connects after this module loads: read it on each call, here
// and in formatFileSize().
export function formatRelativeTime(isoDate: string): Text {
  return formatRelativeTimeIn(isoDate, getLanguage());
}

export function formatFileSize(bytes: number): string {
  return formatFileSizeIn(bytes, getLanguage());
}

export function formatIssueReference(issue: IssueSummary): Text {
  if (issue.source === 'none') return text('shared.format.noIssue');
  return issue.source === 'github' ? rawText(`#${issue.number}`) : text('shared.format.trelloCard');
}
