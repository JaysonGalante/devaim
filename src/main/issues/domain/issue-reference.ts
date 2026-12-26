import { UserFacingError } from '#shared/errors.ts';
import { type IssueReference, readIssueReference } from '#shared/issue-reference.ts';

export type FullIssueReference = Extract<IssueReference, { source: 'trello' }> | { source: 'github'; repo: string; number: number };

export function parseIssueReference(value: string, defaultGithubRepo: string | null): FullIssueReference {
  const reference = readIssueReference(value);
  if (!reference) throw new UserFacingError('errors.issues.invalidReference');
  if (reference.source === 'trello') return reference;
  const repo = reference.repo ?? defaultGithubRepo;
  if (!repo) throw new UserFacingError('errors.issues.noGithubRemote');
  return { ...reference, repo };
}
