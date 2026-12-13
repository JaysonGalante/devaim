import { UserFacingError } from '../../../shared/errors.ts';

const PAGE_PATH = /\/pages\/(\d+)/;
const PAGE_ID_QUERY = /[?&]pageId=(\d+)/;
const BARE_PAGE_ID = /^(\d+)$/;

export function parseConfluencePageId(pageReference: string | undefined): string | null {
  const trimmedReference = pageReference?.trim();
  if (!trimmedReference) return null;
  const match = trimmedReference.match(PAGE_PATH) ?? trimmedReference.match(PAGE_ID_QUERY) ?? trimmedReference.match(BARE_PAGE_ID);
  if (!match?.[1])
    throw new UserFacingError('Paste a Confluence page URL, such as https://….atlassian.net/wiki/spaces/KEY/pages/123456/Title.');
  return match[1];
}
