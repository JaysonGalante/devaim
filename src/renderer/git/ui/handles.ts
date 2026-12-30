// What the view asks of its screen through its template ref.
export interface GitTreeHandle {
  // Shows why what the user asked for failed, as the tree can be longer than the window. A read that the user did not ask
  // for leaves the scroll where it is.
  scrollToError(): void;
  // Gives the focus to the Remove from list of a worktree, or to Refresh for null, once a branch left the list. It does
  // nothing when the user moved the focus meanwhile.
  focusAfterRemoval(worktreePath: string | null): void;
}

export interface ChangedFileListHandle {
  revealChoice(): void;
}
