// An issue or a card, as the user names it: with its address, its number, or its repository and its number. repo is null
// for a number alone, which belongs to the repository chosen.
export type IssueReference =
  | { readonly source: 'trello'; readonly cardId: string }
  | { readonly source: 'github'; readonly repo: string | null; readonly number: number };

// The start of an address, which the user can type without its scheme.
const TRELLO_CARD_URL = /^(?:https?:\/\/)?(?:www\.)?trello\.com\/c\/([A-Za-z0-9]+)/i;
const GITHUB_ISSUE_URL = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)/i;
// A repository needs the # before the number: "auth/oauth2" is the title of a project.
const GITHUB_ISSUE_SHORTHAND = /^(?:([\w.-]+\/[\w.-]+)#|#?)(\d+)$/;
const ADDRESS = /^(?:https?:\/\/|www\.|github\.com\/|trello\.com\/)\S+$/i;

// Null for any other text, such as the title of a project, or for the address of something else.
export function readIssueReference(value: string): IssueReference | null {
  const reference = value.trim();
  const cardId = TRELLO_CARD_URL.exec(reference)?.[1];
  if (cardId) return { source: 'trello', cardId };
  const [, repo, number] = GITHUB_ISSUE_URL.exec(reference) ?? GITHUB_ISSUE_SHORTHAND.exec(reference) ?? [];
  return number ? { source: 'github', repo: repo ?? null, number: Number(number) } : null;
}

// Whether the text is an address alone, such as that of a pull request: no title of a project.
export function isAddress(value: string): boolean {
  return ADDRESS.test(value.trim());
}
