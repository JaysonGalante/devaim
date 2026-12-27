import { type Text, joinTexts, rawText, text } from '#shared/i18n/text.ts';
import { type BranchEntry, isOver } from './project-branches.ts';
import { type StateLabel, describeMainState } from './pull-requests.ts';
import { describeCommentCount } from './review-comments.ts';

// The tabs of the dropdown: a branch is in one of them only.
export type BranchTab = 'pull-requests' | 'branches';

export function findBranchTab({ pullRequest }: BranchEntry): BranchTab {
  return pullRequest ? 'pull-requests' : 'branches';
}

export interface BranchGroup {
  readonly id: 'open' | 'over' | 'branches';
  readonly label: Text;
  readonly isLabelHidden: boolean;
  readonly options: readonly BranchEntry[];
}

// What a tab lists: the open pull requests before those that are over. Without a tab, every branch, as long as nothing tells which
// ones have a pull request.
export function listBranchGroups(entries: readonly BranchEntry[], tab: BranchTab | null): BranchGroup[] {
  const listed = tab === null ? entries : entries.filter((entry) => findBranchTab(entry) === tab);
  const groups: BranchGroup[] =
    tab === 'pull-requests'
      ? [
          {
            id: 'open',
            label: text('projects.changes.openPullRequests'),
            isLabelHidden: true,
            options: listed.filter((entry) => !isOver(entry)),
          },
          { id: 'over', label: text('projects.changes.overPullRequests'), isLabelHidden: false, options: listed.filter(isOver) },
        ]
      : [{ id: 'branches', label: text('projects.changes.picker'), isLabelHidden: true, options: listed }];
  return groups.filter(({ options }) => options.length > 0);
}

// What a line of the dropdown says beside the name: the repository, when the project has several, then what is there to review.
export function describeEntryFacts(
  { repositoryName, pullRequest, worktreePath, commitCount }: BranchEntry,
  { commentCount, uncommittedCount }: { commentCount: number; uncommittedCount: number },
): Text | null {
  const facts = [
    ...(repositoryName === null ? [] : [rawText(repositoryName)]),
    ...(commentCount > 0 ? [describeCommentCount(commentCount)] : []),
    ...(worktreePath === null ? [text('projects.changes.outside')] : []),
    ...(pullRequest === null ? describeWork(commitCount, uncommittedCount) : []),
  ];
  return facts.length > 0 ? joinTexts(facts, ' · ') : null;
}

function describeWork(commitCount: number, uncommittedCount: number): Text[] {
  if (commitCount > 0) {
    return [commitCount === 1 ? text('projects.changes.commitCount') : text('projects.changes.commitCounts', { count: commitCount })];
  }
  if (uncommittedCount === 0) return [];
  return [
    uncommittedCount === 1
      ? text('projects.changes.fileNotCommitted')
      : text('projects.changes.filesNotCommitted', { count: uncommittedCount }),
  ];
}

// The one state that a line of the dropdown shows.
export function describeEntryState({ pullRequest, isGone, isAgentHere }: BranchEntry): StateLabel | null {
  if (pullRequest) return describeMainState(pullRequest);
  if (isGone) return { label: text('feature.gitTree.worktreeGone'), tone: 'warning' };
  return isAgentHere ? { label: text('feature.gitTree.agentHere'), tone: 'success' } : null;
}

// Whether another branch needs the user: its CI failed, or it has comments to send.
export function countBranchesToSee(
  entries: readonly BranchEntry[],
  { chosen, commentCounts }: { chosen: BranchEntry; commentCounts: ReadonlyMap<string, number> },
): number {
  return entries.filter(
    ({ key, pullRequest }) =>
      key !== chosen.key && ((pullRequest?.state === 'open' && pullRequest.checks === 'failed') || (commentCounts.get(key) ?? 0) > 0),
  ).length;
}

// The entries that hold every word of the search, in the number or the title of the pull request, in the branch or in
// the repository.
export function searchEntries(entries: readonly BranchEntry[], search: string): readonly BranchEntry[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter(({ pullRequest, label, repositoryName }) => {
    const searched =
      `${pullRequest ? `#${String(pullRequest.number)} ${pullRequest.title} ` : ''}${label} ${repositoryName ?? ''}`.toLowerCase();
    return words.every((word) => searched.includes(word));
  });
}
