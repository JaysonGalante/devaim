import type { Project, ReportImageUpload } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { buildImageName, isImageContent, numberImageName } from '../domain/document-image.ts';
import type { DevaimFileStore, ProjectRepository } from './ports.ts';

// The images that the user adds to investigation.md, next to it in the .devaim folder.
const INVESTIGATION_IMAGE_FOLDER = 'investigation';

type ImageStore = Pick<DevaimFileStore, 'exists' | 'writeBinary'>;

// Stores an image that the user adds to the investigation of a project, and returns the link to it from the investigation.
export function createInvestigationImage(
  { projects, devaimFiles }: { projects: ProjectRepository; devaimFiles: ImageStore },
  projectId: string,
  image: ReportImageUpload,
): string {
  const imageName = createDocumentImage(devaimFiles, projects.fetch(projectId), INVESTIGATION_IMAGE_FOLDER, image);
  return `${INVESTIGATION_IMAGE_FOLDER}/${imageName}`;
}

// Stores an image that the user adds to a document, in a folder of the .devaim folder. Returns the name it gives the
// image, which no other image of the folder has.
export function createDocumentImage(devaimFiles: ImageStore, project: Project, folder: string, { name, bytes }: ReportImageUpload): string {
  const imageName = buildImageName(name);
  if (!imageName || !isImageContent(bytes)) throw new UserFacingError('errors.review.unsupportedImage');
  let copyNumber = 1;
  while (devaimFiles.exists(project, `${folder}/${numberImageName(imageName, copyNumber)}`)) copyNumber += 1;
  const storedName = numberImageName(imageName, copyNumber);
  devaimFiles.writeBinary(project, `${folder}/${storedName}`, bytes, { isNew: true });
  return storedName;
}
