import { inject } from 'vue';
import type { StoreImage } from '#renderer/projects/index.ts';
import { CONFLUENCE_GATEWAY } from './ports.ts';

// Stores the images that the user adds to the copy of a page. The next push of the page sends them to Confluence.
export function usePageImageStore(projectId: string, pageId: string): StoreImage {
  const confluence = inject(CONFLUENCE_GATEWAY);
  if (!confluence) throw new Error('The Confluence gateway is not provided: createRendererApp() provides it.');
  return (image) => confluence.createConfluencePageImage(projectId, pageId, image);
}
