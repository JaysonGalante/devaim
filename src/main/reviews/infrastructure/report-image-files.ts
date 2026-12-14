import fs from 'node:fs';
import path from 'node:path';
import type { DevaimFileStore } from '#main/projects/application/ports.ts';
import type { Project } from '#shared/contract';
import type { ReportImageFiles } from '../application/ports.ts';

const REVIEWS_FOLDER = 'reviews';

export function createReportImageFiles(devaimFiles: Pick<DevaimFileStore, 'buildPath'>): ReportImageFiles {
  const buildImagePath = (project: Project, imagePath: string) => path.join(devaimFiles.buildPath(project, REVIEWS_FOLDER), imagePath);
  return {
    read(project, imagePath) {
      const reviewsDirectory = devaimFiles.buildPath(project, REVIEWS_FOLDER);
      const filePath = path.join(reviewsDirectory, imagePath);
      if (!fs.existsSync(filePath)) return null;
      const realFilePath = fs.realpathSync(filePath);
      const isInReviews = realFilePath.startsWith(`${fs.realpathSync(reviewsDirectory)}${path.sep}`);
      return isInReviews && fs.statSync(realFilePath).isFile() ? fs.readFileSync(realFilePath) : null;
    },
    exists: (project, imagePath) => fs.existsSync(buildImagePath(project, imagePath)),
    write(project, imagePath, content) {
      const filePath = buildImagePath(project, imagePath);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, content, { flag: 'wx' });
    },
  };
}
