import { UserFacingError } from '#shared/errors.ts';

const PAGE_PATH = /\/pages\/(\d+)/;
const PAGE_ID_QUERY = /[?&]pageId=(\d+)/;
const BARE_PAGE_ID = /^(\d+)$/;

// The id of a page is part of the path of its files.
export function assertPageId(pageId: string): void {
  if (!BARE_PAGE_ID.test(pageId)) throw new Error(`Invalid Confluence page id ${pageId}.`);
}

export function parseConfluencePageId(pageReference: string | undefined): string | null {
  const trimmedReference = pageReference?.trim();
  if (!trimmedReference) return null;
  const match = trimmedReference.match(PAGE_PATH) ?? trimmedReference.match(PAGE_ID_QUERY) ?? trimmedReference.match(BARE_PAGE_ID);
  if (!match?.[1]) throw new UserFacingError('errors.confluence.invalidPageUrl');
  return match[1];
}
