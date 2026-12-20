// What Settings → Repositories asks of its section through its template ref, as a change ends or a form closes: to
// give the focus to Add repository, or to the Edit of a repository, or to Add repository when that one is gone.
export interface RepositoriesSectionHandle {
  focusAdd(): void;
  focusEdit(repositoryId: string): void;
}
