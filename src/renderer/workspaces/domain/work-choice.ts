import type { AssignedIssues, AssignedItem, AssignedSource, Issue } from '#shared/contract';
import { filterByQuery } from '#shared/filter-by-query.ts';
import { type MessageKey, type Text, joinTexts, rawText, text } from '#shared/i18n/text.ts';
import { type IssueReference, isAddress, readIssueReference } from '#shared/issue-reference.ts';
import { type ToldType, suggestTypeFromLabels } from './suggested-type.ts';

// An issue or a card assigned to the user, with where it comes from and the type of project that its labels suggest.
export interface AssignedWork {
  readonly item: AssignedItem;
  readonly origin: string;
  readonly suggestedType: ToldType | null;
}

// A row that starts a project: an issue or a card assigned to the user, the one that the user names, or a title alone.
// The reference is null for the address of something else: the main process says what to give. The title is empty while
// the user has typed nothing.
export type WorkRow =
  | ({ readonly kind: 'assigned'; readonly id: string } & AssignedWork)
  | { readonly kind: 'reference'; readonly id: 'reference'; readonly value: string; readonly reference: IssueReference | null }
  | { readonly kind: 'title'; readonly id: 'title'; readonly title: string };

// What shows over the rows, about what is assigned to the user. isConnectable: an account is not connected yet.
export interface AssignedNotice {
  readonly hint: Text | null;
  readonly isConnectable: boolean;
  readonly failures: readonly Text[];
}

// Why a source lists nothing when its account is not connected: no failure, but a choice of the user.
const NOT_CONNECTED = new Set<MessageKey>(['errors.github.notConnected', 'errors.trello.notConfigured']);

// Both sources in one list, the latest change first.
export function listAssignedWork({ github, trello }: AssignedIssues): AssignedWork[] {
  return [
    ...github.items.map((item) => describeAssignedItem(item, item.context)),
    ...trello.items.map((item) => describeAssignedItem(item, item.context === 'Trello' ? item.context : `Trello · ${item.context}`)),
  ].sort((first, second) => second.item.updatedAt.localeCompare(first.item.updatedAt));
}

// The rows for what the user typed, the best one first, as Enter takes it: the issue that they name, then the issues that
// hold their words. The title comes last, always.
export function listWorkRows(typed: string, assigned: readonly AssignedWork[]): WorkRow[] {
  const reference = readIssueReference(typed);
  const named = reference ? assigned.filter(({ item }) => isSameWork(reference, readIssueReference(item.reference))) : [];
  const matching = filterByQuery(
    assigned.filter((work) => !named.includes(work)),
    typed,
    ({ item, origin }) => `${item.title} ${origin}`,
  );
  // A number alone can be the one of an issue of another repository: its own row stays.
  const isFound = named.length > 0 && !(reference?.source === 'github' && reference.repo === null);
  return [
    ...named.map(toRow),
    ...((reference || isAddress(typed)) && !isFound
      ? [{ kind: 'reference', id: 'reference', value: typed.trim(), reference } as const]
      : []),
    ...matching.map(toRow),
    { kind: 'title', id: 'title', title: typed.trim() },
  ];
}

export function describeAssigned({ github, trello }: AssignedIssues): AssignedNotice {
  const failures = [describeFailure('GitHub', github), describeFailure('Trello', trello)].filter((failure) => failure !== null);
  if (github.items.length > 0 || trello.items.length > 0) {
    // Some users have no Trello account, and need no reminder. Issues of GitHub that are missing, they would look for.
    const isGithubMissing = isNotConnected(github);
    return { hint: isGithubMissing ? text('projects.newProject.githubMissing') : null, isConnectable: isGithubMissing, failures };
  }
  if (failures.length > 0) return { hint: null, isConnectable: false, failures };
  const missing = [isNotConnected(github) && 'GitHub', isNotConnected(trello) && 'Trello'].filter((name) => name !== false);
  return { hint: describeNothing(missing), isConnectable: missing.length > 0, failures };
}

function describeNothing([first, second]: readonly string[]): Text {
  if (first === undefined) return text('projects.newProject.nothingAssigned');
  if (second === undefined) return text('projects.newProject.accountMissing', { account: rawText(first) });
  return text('projects.newProject.notConnected');
}

function isNotConnected({ error }: AssignedSource): boolean {
  return error !== null && NOT_CONNECTED.has(error.key);
}

function describeFailure(name: string, source: AssignedSource): Text | null {
  if (!source.error || isNotConnected(source)) return null;
  return text('projects.newProject.assignedFailed', { source: rawText(name), error: source.error });
}

// What tells an issue from another one. A title alone has no key.
export function identifyIssue({ source, key, title }: Pick<Issue, 'source' | 'key' | 'title'>): string {
  return source === 'none' ? `title:${title}` : key;
}

// Where an issue comes from, in a few words. Null for a title alone.
export function describeWorkSource({ source, number }: Pick<Issue, 'source' | 'number'>): Text | null {
  if (source === 'none') return null;
  return source === 'github' ? rawText(`GitHub #${String(number)}`) : text('shared.format.trelloCard');
}

// The issue on one line, such as "GitHub #101 · CSV import".
export function describeWork(issue: Pick<Issue, 'source' | 'number' | 'title'>): Text {
  const source = describeWorkSource(issue);
  return source ? joinTexts([source, issue.title], ' · ') : rawText(issue.title);
}

function describeAssignedItem(item: AssignedItem, origin: string): AssignedWork {
  return { item, origin, suggestedType: suggestTypeFromLabels(item.labels)?.type ?? null };
}

function toRow(work: AssignedWork): WorkRow {
  return { kind: 'assigned', id: work.item.reference, ...work };
}

// Whether an issue of the list is the one that the user names. A number alone names any issue with this number.
function isSameWork(reference: IssueReference, listed: IssueReference | null): boolean {
  if (reference.source === 'trello') return listed?.source === 'trello' && listed.cardId === reference.cardId;
  return (
    listed?.source === 'github' &&
    listed.number === reference.number &&
    (reference.repo === null || listed.repo?.toLowerCase() === reference.repo.toLowerCase())
  );
}
