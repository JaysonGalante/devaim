import { createDocumentImage } from '#main/projects/application/create-document-image.ts';
import type { DevaimFileStore, ProjectRepository } from '#main/projects/application/ports.ts';
import type { ReportImageUpload } from '#shared/contract';
import { FUNCTIONAL_REVIEW_ID } from '#shared/review-report.ts';

// Stores an image that the user adds to the report of the functional review, and returns the link to it from the report.
export function createReportImage(
  { projects, devaimFiles }: { projects: ProjectRepository; devaimFiles: Pick<DevaimFileStore, 'exists' | 'createBinary'> },
  projectId: string,
  image: ReportImageUpload,
): string {
  const imageName = createDocumentImage(devaimFiles, projects.fetch(projectId), `reviews/${FUNCTIONAL_REVIEW_ID}`, image);
  return `${FUNCTIONAL_REVIEW_ID}/${imageName}`;
}
