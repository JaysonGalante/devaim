import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import { CONFLUENCE_GATEWAY, copiedPagesQuery } from '#renderer/confluence/index.ts';
import { toDriStatus } from '#renderer/dri/index.ts';
import { toInvestigationStatus } from '#renderer/investigations/index.ts';
import { PROJECT_GATEWAY, projectActivitiesQuery, projectsQuery } from '#renderer/projects/index.ts';
import type { Project } from '#shared/contract';
import { type LiveStatus, findLiveStatus, sortByUrgency } from '../domain/live-status.ts';
import { useSeenProjects } from './seen-projects.ts';
import { type GithubReading, POLLING, useBranchFacts } from './use-branch-facts.ts';
import { useReads } from './use-reads.ts';
import { useStatusFiles } from './use-status-files.ts';

export interface ProjectLiveStatus {
  readonly project: Project;
  readonly status: LiveStatus;
}

export interface LiveStatuses {
  // The most urgent first. Undefined until devaim has read once what the agents say, unless there is no project. What git and GitHub
  // say comes later.
  readonly statuses: Readonly<Ref<readonly ProjectLiveStatus[] | undefined>>;
  readonly github: GithubReading;
  // Reads again now what devaim does not hear of by itself.
  readonly readAgain: () => void;
}

// Where each project stands now, whatever the window shows. Call it once, and share what it gives: it follows every project.
export function useLiveStatuses(): LiveStatuses {
  const projects = inject(PROJECT_GATEWAY);
  const confluence = inject(CONFLUENCE_GATEWAY);
  if (!projects || !confluence)
    throw new Error('The projects and confluence gateways are not provided: createRendererApp() provides them.');
  const seenProjects = useSeenProjects();
  const { data: listed } = useQuery(projectsQuery(projects));
  const allProjects = computed(() => listed.value ?? []);
  const listIds = (type: Project['type']) => allProjects.value.filter((project) => project.type === type).map(({ id }) => id);

  const activities = useQuery(projectActivitiesQuery(projects));
  const investigations = useStatusFiles(() => listIds('bug'), 'investigation-status.json');
  const driStatuses = useStatusFiles(() => listIds('dri'), 'dri-status.json');
  const pages = useReads(
    () => listIds('dri'),
    (projectId) => ({ ...copiedPagesQuery(confluence, projectId), ...POLLING }),
  );
  const { findBranchFacts, github, readAgain: readBranchesAgain } = useBranchFacts(allProjects);

  // A project created later does not hide the others while it is read.
  const isReadOnce = shallowRef(false);
  watch(
    () => listed.value !== undefined && !activities.isPending.value && !investigations.isPending() && !driStatuses.isPending(),
    (isRead) => {
      isReadOnce.value ||= isRead;
    },
    { immediate: true },
  );

  function describeProject(project: Project): ProjectLiveStatus {
    const activity = activities.data.value?.[project.id] ?? null;
    const lastTurn = activity?.kind === 'idle' ? activity.lastTurn : null;
    const investigation = investigations.files.value.get(project.id);
    const driStatus = driStatuses.files.value.get(project.id);
    const status = findLiveStatus({
      project,
      activity,
      isLastTurnSeen: lastTurn !== null && seenProjects.hasSeenSince(project.id, lastTurn.endedAt),
      ...findBranchFacts(project),
      investigation: investigation ? toInvestigationStatus(investigation) : null,
      openQuestionCount: driStatus ? toDriStatus(driStatus).questions.filter(({ isAnswered }) => !isAnswered).length : 0,
      pages: pages.byKey().get(project.id)?.data ?? null,
    });
    return { project, status };
  }

  return {
    statuses: computed(() =>
      isReadOnce.value || listed.value?.length === 0 ? sortByUrgency(allProjects.value.map(describeProject)) : undefined,
    ),
    github,
    readAgain: () => {
      for (const read of [activities, ...pages.list()]) void read.refetch();
      readBranchesAgain();
    },
  };
}
