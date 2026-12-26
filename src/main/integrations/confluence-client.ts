import type { ConfluenceCredentials, ConfluenceGateway } from '#main/confluence/application/ports.ts';
import { UserFacingError } from '#shared/errors.ts';

const CHILDREN_PAGE_SIZE = 250;
// While a request waits, the user can neither sync nor push.
const REQUEST_TIMEOUT_MS = 60 * 1000;
// A large image takes a while on a slow network.
const IMAGE_TIMEOUT_MS = 5 * 60 * 1000;

interface ConfluencePageResponse {
  id: string;
  title: string;
  version: { number: number };
  body?: { storage?: { value?: string } };
  _links: { webui: string };
}

export function createConfluenceClient({ siteUrl, email, apiToken }: ConfluenceCredentials): ConfluenceGateway {
  if (!siteUrl || !email || !apiToken) throw new UserFacingError('errors.confluence.notConfigured');
  const baseUrl = siteUrl.replace(/\/+$/, '').replace(/\/wiki$/, '');
  const authorization = `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`;

  // path is the one that an error shows.
  async function request<Result>(
    url: string,
    { path, timeoutMs, ...init }: RequestInit & { path: string; timeoutMs: number },
    read: (response: Response) => Promise<Result>,
  ): Promise<Result> {
    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) throw new UserFacingError('errors.confluence.httpError', { status: response.status, path });
      return await read(response);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') throw new UserFacingError('errors.confluence.noAnswer');
      throw error;
    }
  }

  function requestJson<Result>(pathAndQuery: string, { method = 'GET', body }: { method?: string; body?: unknown } = {}): Promise<Result> {
    return request(
      `${baseUrl}${pathAndQuery}`,
      {
        method,
        headers: { Authorization: authorization, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        path: pathAndQuery.split('?')[0] ?? '',
        timeoutMs: REQUEST_TIMEOUT_MS,
      },
      async (response) => (await response.json()) as Result,
    );
  }

  return {
    async fetchPage(pageId) {
      const page = await requestJson<ConfluencePageResponse>(`/wiki/api/v2/pages/${pageId}?body-format=storage`);
      return {
        id: page.id,
        title: page.title,
        url: `${baseUrl}/wiki${page._links.webui}`,
        version: page.version.number,
        storageBody: page.body?.storage?.value ?? '',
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

    async fetchPageAttachments(pageId) {
      const attachments: Array<{ id: string; title: string; mediaType: string; downloadLink: string }> = [];
      let nextPath: string | null = `/wiki/api/v2/pages/${pageId}/attachments?limit=${CHILDREN_PAGE_SIZE}`;
      while (nextPath) {
        const result: {
          results: Array<{ id: string; title: string; mediaType?: string; downloadLink?: string; _links?: { download?: string } }>;
          _links?: { next?: string };
        } = await requestJson(nextPath);
        for (const item of result.results) {
          const downloadLink = item.downloadLink ?? item._links?.download ?? '';
          if (downloadLink) attachments.push({ id: item.id, title: item.title, mediaType: item.mediaType ?? '', downloadLink });
        }
        nextPath = result._links?.next ?? null;
      }
      return attachments;
    },

    async downloadAttachment(downloadLink) {
      const targetUrl = resolveDownloadUrl(baseUrl, downloadLink);
      const isSameOrigin = new URL(targetUrl).origin === new URL(baseUrl).origin;
      const headers = isSameOrigin ? { Authorization: authorization } : undefined;
      return request(targetUrl, { headers, path: new URL(targetUrl).pathname, timeoutMs: IMAGE_TIMEOUT_MS }, async (response) =>
        Buffer.from(await response.arrayBuffer()),
      );
    },

    async uploadAttachment({ pageId, attachmentId, title, content }) {
      const path = `/wiki/rest/api/content/${pageId}/child/attachment${attachmentId === null ? '' : `/${attachmentId}/data`}`;
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(content)], { type: findMediaType(title) }), title);
      // Confluence tells nobody about the attachment: the new version of the page does.
      form.append('minorEdit', 'true');
      // Confluence refuses a form without this token, which protects those that a browser sends.
      const headers = { Authorization: authorization, Accept: 'application/json', 'X-Atlassian-Token': 'nocheck' };
      await request(`${baseUrl}${path}`, { method: 'POST', headers, body: form, path, timeoutMs: IMAGE_TIMEOUT_MS }, (response) =>
        response.arrayBuffer(),
      );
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

function resolveDownloadUrl(baseUrl: string, downloadLink: string): string {
  if (/^https?:\/\//i.test(downloadLink)) return downloadLink;
  if (downloadLink.startsWith('/wiki/')) return `${baseUrl}${downloadLink}`;
  if (downloadLink.startsWith('/')) return `${baseUrl}/wiki${downloadLink}`;
  return `${baseUrl}/wiki/${downloadLink}`;
}

function findMediaType(fileName: string): string {
  const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
  return `image/${extension === 'jpg' ? 'jpeg' : extension}`;
}
