import type { ProjectRepository } from '#main/projects/application/ports.ts';
import type { ReportImageUpload } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { buildReportImageName, buildReportImagePath, isImageContent } from '../domain/report-image-name.ts';
import type { ReportImageFiles } from './ports.ts';

export function createReportImage(
  { projects, reportImages }: { projects: ProjectRepository; reportImages: ReportImageFiles },
  projectId: string,
  { name, bytes }: ReportImageUpload,
): string {
  const project = projects.fetch(projectId);
  const imageName = buildReportImageName(name);
  if (!imageName || !isImageContent(bytes)) throw new UserFacingError('Only PNG, JPEG, GIF and WebP images can go in the report.');
  let copyNumber = 1;
  while (reportImages.exists(project, buildReportImagePath(imageName, copyNumber))) copyNumber += 1;
  const imagePath = buildReportImagePath(imageName, copyNumber);
  reportImages.write(project, imagePath, bytes);
  return imagePath;
}
