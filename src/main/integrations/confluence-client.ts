import { UserFacingError } from '../../shared/errors.ts';
import type { ConfluenceCredentials, ConfluenceGateway } from '../confluence/application/ports.ts';

const CHILDREN_PAGE_SIZE = 250;
const LOSSY_ELEMENT = /<ac:(?:structured-macro(?![^>]*ac:name="code")|link|image|task-list|emoticon|layout)\b/g;

interface ConfluencePageResponse {
  id: string;
  title: string;
  version: { number: number };
  body?: { storage?: { value?: string } };
  _links: { webui: string };
}

export function createConfluenceClient({ siteUrl, email, apiToken }: ConfluenceCredentials): ConfluenceGateway {
  if (!siteUrl || !email || !apiToken)
    throw new UserFacingError('Add the Confluence site URL, email and API token in Settings to sync pages.');
  const baseUrl = siteUrl.replace(/\/+$/, '').replace(/\/wiki$/, '');
  const authorization = `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`;

  async function requestJson<Result>(
    pathAndQuery: string,
    { method = 'GET', body }: { method?: string; body?: unknown } = {},
  ): Promise<Result> {
    const response = await fetch(`${baseUrl}${pathAndQuery}`, {
      method,
      headers: { Authorization: authorization, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok)
      throw new UserFacingError('Confluence answered {status} for {path}.', {
        status: response.status,
        path: pathAndQuery.split('?')[0] ?? '',
      });
    return (await response.json()) as Result;
  }

  return {
    async fetchPage(pageId) {
      const page = await requestJson<ConfluencePageResponse>(`/wiki/api/v2/pages/${pageId}?body-format=storage`);
      const storageBody = page.body?.storage?.value ?? '';
      return {
        id: page.id,
        title: page.title,
        url: `${baseUrl}/wiki${page._links.webui}`,
        version: page.version.number,
        storageBody,
        lossyElementCount: storageBody.match(LOSSY_ELEMENT)?.length ?? 0,
      };
    },

    async fetchChildPageIds(pageId) {
      const childIds: string[] = [];
      let nextPath: string | null = `/wiki/api/v2/pages/${pageId}/children?limit=${CHILDREN_PAGE_SIZE}`;
      while (nextPath) {
        const result: { results: Array<{ id: string }>; _links?: { next?: string } } = await requestJson(nextPath);
        childIds.push(...result.results.map((child) => child.id));
        nextPath = result._links?.next ?? null;
      }
      return childIds;
    },

    async updatePage({ pageId, title, storageBody, version }) {
      await requestJson(`/wiki/api/v2/pages/${pageId}`, {
        method: 'PUT',
        body: {
          id: pageId,
          status: 'current',
          title,
          body: { representation: 'storage', value: storageBody },
          version: { number: version, message: 'Updated from devaim' },
        },
      });
    },
  };
}
