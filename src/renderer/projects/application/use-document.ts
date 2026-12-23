import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import { resolveLocalImageUrl } from '#shared/local-media.ts';
import { PROJECT_GATEWAY } from './ports.ts';
import { devaimFileQuery, projectsQuery } from './queries.ts';

export interface ProjectDocument {
  // The Markdown of the document. Null when its file does not exist, undefined until it was read once.
  readonly markdown: Readonly<Ref<string | null | undefined>>;
  // Why the last read failed, null once one works, and how many failed so far.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  // When the document was last read, or changed: its images may have changed since.
  readonly readAt: Readonly<Ref<number>>;
  readonly readAgain: () => Promise<unknown>;
  // Opens a link of the document in the browser.
  readonly openLink: (url: string) => void;
}

// A Markdown file of the .devaim folder of a project, such as its issue. It is read each time its tab shows, and follows
// what the agent writes from then on.
export function useDocument(projectId: string, fileName: string, isShown: () => boolean): ProjectDocument {
  const projects = inject(PROJECT_GATEWAY);
  const desktop = inject(DESKTOP_GATEWAY);
  if (!projects || !desktop) throw new Error('The projects and desktop gateways are not provided: createRendererApp() provides them.');
  const { data, error, errorUpdateCount, dataUpdatedAt, refetch } = useQuery(
    computed(() => ({ ...devaimFileQuery(projects, projectId, fileName), enabled: isShown(), gcTime: 0 })),
  );
  return {
    markdown: data,
    error,
    failures: errorUpdateCount,
    readAt: dataUpdatedAt,
    readAgain: () => refetch(),
    openLink: (url) => {
      void desktop.openExternal(url);
    },
  };
}

// Gives the address to load each image of a document from, given its source in the document. An image is a file of the
// .devaim folder, or on the web: any other gives null, such as a file elsewhere on the computer.
export function useDocumentImages(projectId: string): (source: string) => string | null {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const { data } = useQuery(projectsQuery(projects));
  return (source) => {
    const project = data.value?.find((candidate) => candidate.id === projectId);
    return project ? resolveLocalImageUrl(`${project.worktreePath}/.devaim`, source) : null;
  };
}
