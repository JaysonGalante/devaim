import { inject } from 'vue';
import { type StoreImage, useProject } from '#renderer/projects/index.ts';
import { resolveReportImageUrl } from '#shared/review-report.ts';
import { REVIEW_GATEWAY } from './ports.ts';

export interface ReportImages {
  // The address to load an image of a report from, given its source in the report. Null refuses it.
  readonly findImageUrl: (source: string) => string | null;
  readonly storeImage: StoreImage;
}

// The images of the reports of a project, which are files next to them. The user adds some to that of the functional review.
export function useReportImages(projectId: string): ReportImages {
  const reviews = inject(REVIEW_GATEWAY);
  if (!reviews) throw new Error('The reviews gateway is not provided: createRendererApp() provides it.');
  const project = useProject(projectId);
  return {
    findImageUrl: (source) => (project.value ? resolveReportImageUrl(project.value.worktreePath, source) : null),
    storeImage: (image) => reviews.createFunctionalReviewImage(projectId, image),
  };
}
