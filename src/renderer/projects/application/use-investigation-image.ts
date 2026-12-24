import { inject } from 'vue';
import { PROJECT_GATEWAY } from './ports.ts';
import type { StoreImage } from './use-added-images.ts';

// Stores the images that the user adds to the investigation of a project.
export function useInvestigationImageStore(projectId: string): StoreImage {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  return (image) => projects.createInvestigationImage(projectId, image);
}
