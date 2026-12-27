import type { BranchCommit } from '#shared/contract';
import { readFileChanges } from './file-changes.ts';

const COMMIT_START = 'commit';
const FIELD_COUNT = 6;

// What to ask of `git log` with --raw --numstat -z, for parseCommitList() to read it.
export const COMMIT_LIST_FORMAT = `--format=${COMMIT_START}%x00%H%x00%h%x00%an%x00%aI%x00%cI%x00%s%x00`;

// The commits with their files, in the order of the output.
export function parseCommitList(output: string): BranchCommit[] {
  const tokens = output.split('\0');
  const commits: BranchCommit[] = [];
  let index = 0;
  while (tokens[index] === COMMIT_START) {
    const fieldsStart = index + 1;
    const [hash = '', shortHash = '', author = '', authoredAt = '', committedAt = '', subject = ''] = tokens.slice(
      fieldsStart,
      fieldsStart + FIELD_COUNT,
    );
    const { files, end } = readFileChanges(tokens, fieldsStart + FIELD_COUNT);
    commits.push({ hash, shortHash, subject, author, authoredAt, committedAt, files });
    index = end;
  }
  return commits;
}
