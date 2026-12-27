import type { ReviewComment } from './review-comments.ts';

const MAX_QUOTE_LENGTH = 200;

// A branch as the agent has to find it.
export interface RequestedBranch {
  readonly name: string;
  // Null when it has none on this computer.
  readonly worktreePath: string | null;
  // The number of its pull request.
  readonly number: number | null;
}

// What devaim asks the agent once the user sends comments, in English in every language of the app. branch is the one they are
// on, when the project has several. The branches of stacked are stacked on it, each after the one that it is based on.
export function buildCommentsRequest(
  comments: readonly ReviewComment[],
  branch: RequestedBranch | null,
  stacked: ReadonlyArray<{ branch: RequestedBranch; base: string }> = [],
): string {
  const subject = comments.length === 1 ? 'this review comment' : `these ${String(comments.length)} review comments`;
  const where = branch === null ? 'your changes' : `the changes of ${describeBranch(branch)}`;
  return [
    `Address ${subject} on ${where}. The lines quoted, with their numbers, are those from when I wrote each comment.`,
    ...comments.map((comment, index) => describeItem(`${String(index + 1)}. `, describeComment(comment))),
    'Once you are done, commit your changes. Push them only if the branch has an open pull request.',
    ...(stacked.length > 0 ? describeUpdates(stacked) : []),
  ].join('\n\n');
}

function describeUpdates(stacked: ReadonlyArray<{ branch: RequestedBranch; base: string }>): string[] {
  return [
    'Then update the branches stacked on it, in this order, so that each one has your new commits:',
    stacked.map(({ branch, base }, index) => `${String(index + 1)}. Merge \`${base}\` into ${describeBranch(branch)}.`).join('\n'),
    'Update them with merge commits only: never rebase, amend or force-push them. Solve the conflicts, and check that each branch still works. Push each one that has an open pull request.',
  ];
}

// What devaim asks the agent once the user wants the pull request of the branch. The brief of a project tells the agent not to
// post on GitHub: the message is the approval of the user. branch is the one to open, when the project has several, and base the
// one that it is stacked on.
export function buildOpeningRequest(branch: RequestedBranch | null, base: RequestedBranch | null = null): string {
  const subject = branch === null ? 'your branch' : describeName(branch);
  const place = branch?.worktreePath ? `, from the worktree ${branch.worktreePath}` : '';
  const conventions = base
    ? `Its base branch is ${describeName(base)}, as it is stacked on it. Follow the conventions of the repository for its title and its description.`
    : 'Follow the conventions of the repository for its title, its description and its base branch.';
  return [
    `Open the pull request of ${subject} on GitHub${place}. This is my approval to push the branch and to post the pull request, even if your brief says not to post.`,
    `First commit what belongs to it and is not committed yet. ${conventions} If the last pull request of the branch is merged or closed, open a new one.`,
  ].join('\n\n');
}

// What devaim asks the agent once the user wants the next pull request of the project, on top of the last one of its stack.
export function buildAnotherRequest(top: RequestedBranch): string {
  return [
    `Open another pull request of this project on GitHub, on top of ${describeName(top)}. This is my approval to push its branch and to post it, even if your brief says not to post.`,
    `Do the next part of the work in a new branch that starts from \`${top.name}\`, in a worktree of its own. Its base branch is \`${top.name}\`. Follow the conventions of the repository for its name, its commits, its title and its description. If nothing is left to do, or if you do not know what comes next, ask me before you start.`,
  ].join('\n\n');
}

function describeName({ name, number }: RequestedBranch): string {
  return number === null ? `\`${name}\`` : `\`${name}\` (pull request #${String(number)})`;
}

function describeBranch(branch: RequestedBranch): string {
  const { worktreePath } = branch;
  return `${describeName(branch)}, ${worktreePath === null ? 'which has no worktree on this computer: create one for it' : `in the worktree ${worktreePath}`}`;
}

function describeComment({ path, line, origin, text }: ReviewComment): string {
  const place = `${line.kind === 'removed' ? 'removed line' : 'line'} ${String(line.number)}`;
  const commit = origin.kind === 'commit' ? `, in the commit ${origin.commit.shortHash} (${origin.commit.subject})` : '';
  return [`${path}, ${place}${commit}`, quoteLines(line), text].join('\n\n');
}

// The line of the comment, between those around it: alone, a line such as a bracket would fit many places.
function quoteLines({ number, text, before, after }: ReviewComment['line']): string {
  const lines = [...before.toReversed(), text, ...after];
  return lines.map((line, index) => `> ${String(number - before.length + index)}: ${cutLine(line)}`).join('\n');
}

function cutLine(line: string): string {
  return line.length > MAX_QUOTE_LENGTH ? `${line.slice(0, MAX_QUOTE_LENGTH)}…` : line;
}

// An item of a Markdown list, whose next lines go under its first word. So a comment cannot be taken for the next item.
function describeItem(marker: string, content: string): string {
  return marker + content.replaceAll(/\n(?=[^\n])/g, `\n${' '.repeat(marker.length)}`);
}
