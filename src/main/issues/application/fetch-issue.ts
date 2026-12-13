import type { AssignedIssues, AssignedSource, Issue } from '../../../shared/contract/issues.ts';
import { decodeErrorMessage, encodeErrorMessage } from '../../../shared/errors.ts';
import type { SettingsStore } from '../../settings/application/ports.ts';
import { parseIssueReference } from '../domain/issue-reference.ts';
import type { GithubIssueGateway, TrelloCardGateway } from './ports.ts';

const MAX_ASSIGNED_ITEMS = 50;

interface IssueDependencies {
  settings: SettingsStore;
  github: GithubIssueGateway;
  trello: TrelloCardGateway;
}

export async function fetchIssue({ settings, github, trello }: IssueDependencies, reference: string): Promise<Issue> {
  const parsedReference = parseIssueReference(reference, await github.fetchRepoName(settings.fetch().repoPath));
  if (parsedReference.source === 'trello') return trello.fetchCard(parsedReference.cardId);
  return github.fetchIssue(parsedReference.repo, parsedReference.number);
}

export async function fetchAssignedIssues({ github, trello }: Omit<IssueDependencies, 'settings'>): Promise<AssignedIssues> {
  const [githubResult, trelloResult] = await Promise.allSettled([
    github.searchAssignedIssues(MAX_ASSIGNED_ITEMS),
    trello.fetchAssignedCards(MAX_ASSIGNED_ITEMS),
  ]);
  return { github: buildSourceResult(githubResult), trello: buildSourceResult(trelloResult) };
}

function buildSourceResult(result: PromiseSettledResult<AssignedSource['items']>): AssignedSource {
  if (result.status === 'fulfilled') return { items: result.value, error: null };
  return { items: [], error: decodeErrorMessage(encodeErrorMessage(result.reason)) };
}
