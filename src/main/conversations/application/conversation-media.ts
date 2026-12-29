import type { ProjectRepository } from '#main/projects/application/ports.ts';
import type { ProjectMedia } from '#shared/contract';
import type { MediaAddress } from '#shared/media-address.ts';
import type { OpenConversations } from './open-conversations.ts';
import type { FoundProjectMedia, MediaContent, ProjectMediaFiles } from './ports.ts';

export interface MediaDependencies {
  projects: Pick<ProjectRepository, 'fetch' | 'has'>;
  openConversations: Pick<OpenConversations, 'find'>;
  projectMediaFiles: ProjectMediaFiles;
}

// The pictures, the videos and the sounds among the files that the agent names. The others are left out, such as one that is not there.
export async function findProjectMedia(
  { projects, projectMediaFiles }: MediaDependencies,
  projectId: string,
  names: readonly string[],
): Promise<ProjectMedia[]> {
  const { worktreePath } = projects.fetch(projectId);
  const found = await Promise.all(names.map((name) => projectMediaFiles.find(worktreePath, name)));
  const media = found.flatMap((file) => (file ? [file.media] : []));
  // The agent can name the same file in two ways.
  return media.filter(({ path }, index) => media.findIndex((other) => other.path === path) === index);
}

// What the window loads from an address of devaim. Null for what is not there: the window asks for what it shows, but its text comes from
// the agent, so nothing else opens.
export async function openMedia(
  { projects, openConversations, projectMediaFiles }: MediaDependencies,
  address: MediaAddress,
): Promise<MediaContent | FoundProjectMedia | null> {
  if (!projects.has(address.projectId)) return null;
  if (address.source === 'project') return projectMediaFiles.find(projects.fetch(address.projectId).worktreePath, address.path);
  const opened = await openConversations.find(address.projectId);
  return opened ? opened.agent.readMedia(address.mediaId) : null;
}
