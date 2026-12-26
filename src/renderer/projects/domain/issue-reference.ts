import type { IssueSummary } from '#shared/contract';
import { type Text, rawText, text } from '#shared/i18n/text.ts';

// What tells the issue of a project from another one, in a few words: its number on GitHub, or where it comes from.
export function describeIssueReference({ source, number }: IssueSummary): Text {
  if (source === 'none') return text('shared.format.noIssue');
  return source === 'github' ? rawText(`#${String(number)}`) : text('shared.format.trelloCard');
}
