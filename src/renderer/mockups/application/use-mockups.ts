import { type Query, useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import type { FigmaFrame, FigmaLink, FigmaMockups } from '#shared/contract';
import { nameLink } from '../domain/mockups.ts';
import { MOCKUP_GATEWAY } from './ports.ts';
import { figmaLinksQuery, figmaMockupsQuery } from './queries.ts';

// Stands for the link of the mockups while the project has none: it is never read.
const NO_LINK: FigmaLink = { fileKey: '', nodeId: null, url: '' };

export interface MockupsOfProject {
  // The Figma links of the project, as last read. Undefined until read once.
  readonly links: Readonly<Ref<readonly FigmaLink[] | undefined>>;
  // The link whose mockups show: the first one until the user chooses. It stays while the project has it.
  readonly link: Readonly<Ref<FigmaLink | null>>;
  readonly chooseLink: (link: FigmaLink) => void;
  // The mockups of the link, as last read. Undefined until read once for that link.
  readonly mockups: Readonly<Ref<FigmaMockups | undefined>>;
  // The mockup on screen: the first one until the user chooses. It stays on Refresh, while the link has it.
  readonly frame: Readonly<Ref<FigmaFrame | undefined>>;
  readonly showFrame: (frame: FigmaFrame) => void;
  // Whether there is nothing to show yet.
  readonly isLoading: Readonly<Ref<boolean>>;
  // Why the last read failed, null once one works, and how many failed so far.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  // Whether the mockups of the link are read again for the user.
  readonly isRefreshing: Readonly<Ref<boolean>>;
  // Reads the links again, then the mockups of the link on screen.
  readonly refresh: () => Promise<void>;
  readonly openInFigma: (frame: FigmaFrame) => void;
}

// The mockups that a project links to. Its links are read each time isShown() turns true, and follow its files. Figma limits
// how many reads an account can make, to 20 a month for some. So the mockups of a link are read once, whether that works or
// not, then when the user refreshes, or when the Figma account changes.
export function useMockups(projectId: string, isShown: () => boolean): MockupsOfProject {
  const mockups = inject(MOCKUP_GATEWAY);
  const desktop = inject(DESKTOP_GATEWAY);
  if (!mockups || !desktop) throw new Error('The mockups and desktop gateways are not provided: createRendererApp() provides them.');
  const link = shallowRef<FigmaLink | null>(null);
  const linkName = computed(() => (link.value ? nameLink(link.value) : null));
  const refreshedLinkName = shallowRef<string | null>(null);
  const chosenFrameId = shallowRef<string | null>(null);

  const linksRead = useQuery(computed(() => ({ ...figmaLinksQuery(mockups, projectId), enabled: isShown(), gcTime: 0, shallow: true })));
  const mockupsRead = useQuery(
    computed(() => {
      const canRead = isShown() && link.value !== null;
      return {
        ...figmaMockupsQuery(mockups, link.value ?? NO_LINK),
        enabled: ({ state }: Pick<Query, 'state'>) => canRead && state.status === 'pending',
        gcTime: Infinity,
        shallow: true,
      };
    }),
  );

  watch(linksRead.data, (links) => {
    if (links) chooseLink(links.find(isOnScreen) ?? links[0] ?? null);
  });

  function isOnScreen(candidate: FigmaLink): boolean {
    return nameLink(candidate) === linkName.value;
  }

  // Two files can have a frame of the same id.
  function chooseLink(next: FigmaLink | null): void {
    if (!next || !isOnScreen(next)) chosenFrameId.value = null;
    link.value = next;
  }

  const frame = computed(() => {
    const frames = mockupsRead.data.value?.frames ?? [];
    return frames.find(({ id }) => id === chosenFrameId.value) ?? frames[0];
  });

  return {
    links: linksRead.data,
    link,
    chooseLink,
    mockups: mockupsRead.data,
    frame,
    showFrame: ({ id }) => {
      chosenFrameId.value = id;
    },
    isLoading: computed(() => linksRead.isLoading.value || mockupsRead.isLoading.value),
    error: computed(() => linksRead.error.value ?? mockupsRead.error.value),
    failures: computed(() => linksRead.errorUpdateCount.value + mockupsRead.errorUpdateCount.value),
    isRefreshing: computed(() => refreshedLinkName.value !== null && refreshedLinkName.value === linkName.value),
    refresh: async () => {
      const refreshed = linkName.value;
      refreshedLinkName.value = refreshed;
      // Figma can give a new mockup before the one on screen.
      if (frame.value) chosenFrameId.value = frame.value.id;
      await linksRead.refetch();
      // Another link can take its place meanwhile: it reads its mockups by itself.
      if (refreshed !== null && linkName.value === refreshed) await mockupsRead.refetch();
      if (refreshedLinkName.value === refreshed) refreshedLinkName.value = null;
    },
    openInFigma: ({ url }) => {
      void desktop.openExternal(url);
    },
  };
}
