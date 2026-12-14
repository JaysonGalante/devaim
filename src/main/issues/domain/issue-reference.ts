import { UserFacingError } from '#shared/errors.ts';

export type IssueReference = { source: 'trello'; cardId: string } | { source: 'github'; repo: string; number: number };

const TRELLO_CARD_URL = /^https:\/\/trello\.com\/c\/([A-Za-z0-9]+)/;
const GITHUB_ISSUE_URL = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)/;
const GITHUB_ISSUE_SHORTHAND = /^(?:([\w.-]+\/[\w.-]+))?#?(\d+)$/;

export function parseIssueReference(reference: string, defaultGithubRepo: string | null): IssueReference {
  const trimmedReference = reference.trim();
  const trelloMatch = trimmedReference.match(TRELLO_CARD_URL);
  if (trelloMatch?.[1]) return { source: 'trello', cardId: trelloMatch[1] };

  const urlMatch = trimmedReference.match(GITHUB_ISSUE_URL);
  if (urlMatch?.[1]) return { source: 'github', repo: urlMatch[1], number: Number(urlMatch[2]) };

  const shorthandMatch = trimmedReference.match(GITHUB_ISSUE_SHORTHAND);
  if (!shorthandMatch) {
    throw new UserFacingError('errors.issues.invalidReference');
  }
  const repo = shorthandMatch[1] ?? defaultGithubRepo;
  if (!repo) throw new UserFacingError('errors.issues.noGithubRemote');
  return { source: 'github', repo, number: Number(shorthandMatch[2]) };
}
