import type { FileEdit, Project } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

// A file in the Changes tab: the worktree of its branch, and its path there.
export interface ChangedFilePlace {
  readonly worktreePath: string;
  readonly path: string;
}

// Where an edited file is, for the user.
export interface EditedFilePlace {
  // Its path from the folder of the project. In another worktree of the project, it starts with the folder of that one, and elsewhere
  // it is whole.
  readonly shownPath: string;
  // Null for a file that the Changes tab never lists.
  readonly inChanges: ChangedFilePlace | null;
}

// The notes that devaim keeps for the agent, which git does not follow.
const NOTES_FOLDER = '.devaim/';
const LABELS: Record<FileEdit['kind'], Text> = {
  added: text('conversations.edit.added'),
  changed: text('conversations.edit.changed'),
  deleted: text('conversations.edit.deleted'),
  overwritten: text('conversations.edit.overwritten'),
};

export function describeEdit({ kind }: FileEdit): Text {
  return LABELS[kind];
}

// A worktree can be inside another one: the file is in the deepest one.
export function placeEditedFile(filePath: string, { worktreePath: ownWorktree, branches = [] }: ProjectFolders): EditedFilePlace {
  const worktrees = [ownWorktree, ...branches.map(({ worktreePath }) => worktreePath)];
  const [worktreePath] = worktrees.filter((folder) => filePath.startsWith(`${folder}/`)).sort((one, other) => other.length - one.length);
  if (worktreePath === undefined) return { shownPath: filePath, inChanges: null };
  const path = filePath.slice(worktreePath.length + 1);
  return {
    shownPath: worktreePath === ownWorktree ? path : `${worktreePath.slice(worktreePath.lastIndexOf('/') + 1)}/${path}`,
    inChanges: path.startsWith(NOTES_FOLDER) ? null : { worktreePath, path },
  };
}

export type ProjectFolders = Pick<Project, 'worktreePath' | 'branches'>;
