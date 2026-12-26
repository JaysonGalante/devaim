import { createDocumentImage } from '#main/projects/application/create-document-image.ts';
import type { DevaimFileStore, ProjectRepository } from '#main/projects/application/ports.ts';
import type { ReportImageUpload } from '#shared/contract';
import { addHashToName, buildPageImageFolder, buildPageImageLink } from '../domain/page-image.ts';

// Stores an image that the user adds to the copy of a Confluence page, and returns the link to it from there. Its name is
// its own: browsers name every pasted image image.png, and Confluence keeps the attachments that a page no longer shows.
export function createPageImage(
  { projects, devaimFiles }: { projects: ProjectRepository; devaimFiles: Pick<DevaimFileStore, 'exists' | 'createBinary'> },
  { projectId, pageId }: { projectId: string; pageId: string },
  { name, bytes }: ReportImageUpload,
): string {
  const image = { name: addHashToName(name, bytes), bytes };
  const fileName = createDocumentImage(devaimFiles, projects.fetch(projectId), buildPageImageFolder(pageId), image);
  return buildPageImageLink({ pageId, fileName });
}
