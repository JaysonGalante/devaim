import type { Issue } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

export function buildTitleOnlyIssue(title: string): Issue {
  const trimmedTitle = title.trim();
  if (!trimmedTitle) throw new UserFacingError('Enter a title for the project.');
  return { source: 'none', key: '', number: null, title: trimmedTitle, url: '', labels: [], body: '', comments: [] };
}
