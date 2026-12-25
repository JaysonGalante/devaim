import type { DevaimFileStore } from '#main/projects/application/ports.ts';
import { readFileInside } from '#main/shared/infrastructure/read-file-inside.ts';
import type { ReportImageFiles } from '../application/ports.ts';

const REVIEWS_FOLDER = 'reviews';

export function createReportImageFiles(devaimFiles: Pick<DevaimFileStore, 'buildPath'>): ReportImageFiles {
  return { read: (project, imagePath) => readFileInside(devaimFiles.buildPath(project, REVIEWS_FOLDER), imagePath) };
}
