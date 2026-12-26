import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import { PROJECT_GATEWAY, updateProject, useProject } from '#renderer/projects/index.ts';
import { useRelativeTime } from '#renderer/shared/i18n/index.ts';
import type { ConfluenceTree } from '#shared/contract';
import { type CopyState, describeCopy, isCopyOld } from '../domain/page-copies.ts';
import { CONFLUENCE_GATEWAY } from './ports.ts';
import { confluenceTreeQuery, discardConfluenceChanges, pushConfluencePage, syncConfluence } from './queries.ts';

export interface ConfluencePages {
  // Whether the project has a root page.
  readonly isLinked: Readonly<Ref<boolean>>;
  // The pages copied from Confluence. Null before the first copy, undefined until read once.
  readonly tree: Readonly<Ref<ConfluenceTree | null | undefined>>;
  readonly readError: Readonly<Ref<unknown>>;
  readonly readFailures: Readonly<Ref<number>>;
  // How the copy goes: when it was made, or why it could not be. Null until known.
  readonly copyState: Readonly<Ref<CopyState | null>>;
  // Whether the last copy failed.
  readonly hasSyncFailed: Readonly<Ref<boolean>>;
  readonly isSyncing: Readonly<Ref<boolean>>;
  // Whether one of the actions below runs. The others do nothing meanwhile.
  readonly isBusy: Readonly<Ref<boolean>>;
  // Links the root page of the project, then copies it.
  readonly link: (address: string) => Promise<void>;
  // Why the last address was refused, and how many were so far.
  readonly linkError: Readonly<Ref<unknown>>;
  readonly linkFailures: Readonly<Ref<number>>;
  readonly sync: () => Promise<void>;
  // devaim asks the user to confirm a push and a discard. A discard then syncs: Confluence can have a newer version.
  readonly push: (pageId: string) => Promise<void>;
  readonly discard: (pageId: string) => Promise<void>;
  // Why the last push or discard failed, and for which page, until the next action.
  readonly changeFailure: Readonly<Ref<{ readonly pageId: string; readonly error: unknown } | null>>;
}

// The Confluence pages of a project. The list is read each time isShown() turns true, and follows what the agent writes in
// the pages. An old copy is made again as the screen opens. One action runs at a time: a sync that read a page right before
// its push would copy the older version over it.
export function useConfluencePages(projectId: string, isShown: () => boolean): ConfluencePages {
  const confluence = inject(CONFLUENCE_GATEWAY);
  const projects = inject(PROJECT_GATEWAY);
  if (!confluence || !projects)
    throw new Error('The Confluence and projects gateways are not provided: createRendererApp() provides them.');
  const data = { queryClient: useQueryClient(), confluence, projects };
  const project = useProject(projectId);
  const isLinked = computed(() => Boolean(project.value?.confluencePageId));
  const {
    data: tree,
    error: readError,
    errorUpdateCount: readFailures,
    isFetchedAfterMount,
  } = useQuery(
    computed(() => ({ ...confluenceTreeQuery(confluence, projectId), enabled: isShown() && isLinked.value, gcTime: 0, shallow: true })),
  );

  const isBusy = shallowRef(false);
  const isSyncing = shallowRef(false);
  const syncError = shallowRef<unknown>(null);
  const linkError = shallowRef<unknown>(null);
  const linkFailures = shallowRef(0);
  const pushedPageId = shallowRef<string | null>(null);
  const changeFailure = shallowRef<{ pageId: string; error: unknown } | null>(null);
  const age = useRelativeTime(() => tree.value?.syncedAt ?? null);

  async function runAlone(action: () => Promise<void>): Promise<void> {
    if (isBusy.value) return;
    isBusy.value = true;
    changeFailure.value = null;
    pushedPageId.value = null;
    try {
      await action();
    } finally {
      isBusy.value = false;
    }
  }

  async function copyPages(): Promise<void> {
    isSyncing.value = true;
    try {
      await syncConfluence(data, projectId);
      syncError.value = null;
    } catch (error) {
      syncError.value = error;
    }
    isSyncing.value = false;
  }

  async function linkPage(address: string): Promise<void> {
    linkError.value = null;
    try {
      await updateProject(data, projectId, { confluencePageUrl: address });
    } catch (error) {
      linkError.value = error;
      linkFailures.value += 1;
      return;
    }
    await copyPages();
  }

  const changePage = (pageId: string, change: () => Promise<void>) =>
    runAlone(async () => {
      try {
        await change();
      } catch (error) {
        changeFailure.value = { pageId, error };
      }
    });

  const sync = () => runAlone(copyPages);

  // The first copy that this screen reads, undefined until then.
  const firstTree = computed(() => (isFetchedAfterMount.value ? tree.value : undefined));
  watch(
    firstTree,
    (first) => {
      if (first !== undefined && isCopyOld(first, Date.now())) void sync();
    },
    { once: true },
  );

  return {
    isLinked,
    tree,
    readError,
    readFailures,
    copyState: computed(() =>
      describeCopy({
        tree: tree.value,
        age: age.value,
        isSyncing: isSyncing.value,
        syncError: syncError.value,
        pushedPageId: pushedPageId.value,
      }),
    ),
    hasSyncFailed: computed(() => syncError.value !== null),
    isSyncing,
    isBusy,
    link: (address) => runAlone(() => linkPage(address)),
    linkError,
    linkFailures,
    sync,
    push: (pageId) =>
      changePage(pageId, async () => {
        if (await pushConfluencePage(data, projectId, pageId)) pushedPageId.value = pageId;
      }),
    discard: (pageId) =>
      changePage(pageId, async () => {
        if (await discardConfluenceChanges(data, projectId, pageId)) await copyPages();
      }),
    changeFailure,
  };
}
