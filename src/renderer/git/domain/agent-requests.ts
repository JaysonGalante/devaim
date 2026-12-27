import type { ReviewComment } from './review-comments.ts';

const MAX_QUOTE_LENGTH = 200;

// What devaim asks the agent once the user sends comments, in English in every language of the app. worktreePath is the
// worktree they are on, when the project has several.
export function buildCommentsRequest(comments: readonly ReviewComment[], worktreePath: string | null): string {
  const subject = comments.length === 1 ? 'this review comment' : `these ${String(comments.length)} review comments`;
  const where = worktreePath === null ? 'your changes' : `the changes in the worktree ${worktreePath}`;
  return [
    `Address ${subject} on ${where}. The lines quoted, with their numbers, are those from when I wrote each comment.`,
    ...comments.map((comment, index) => describeItem(`${String(index + 1)}. `, describeComment(comment))),
    'Once you are done, commit your changes. Push them only if the branch has an open pull request.',
  ].join('\n\n');
}

// What devaim asks the agent once the user wants the pull request of the branch. The brief of a project tells the agent not to
// post on GitHub: the message is the approval of the user. worktreePath is the one of the branch, when the project has several.
export function buildOpeningRequest(worktreePath: string | null): string {
  const branch = worktreePath === null ? 'your branch' : `the branch of the worktree ${worktreePath}`;
  return [
    `Open the pull request of ${branch} on GitHub. This is my approval to push the branch and to post the pull request, even if your brief says not to post.`,
    'First commit what belongs to it and is not committed yet. Follow the conventions of the repository for its title, its description and its base branch. If the last pull request of the branch is merged or closed, open a new one.',
  ].join('\n\n');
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
