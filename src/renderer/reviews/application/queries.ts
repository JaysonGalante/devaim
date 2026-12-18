import { type QueryClient, type QueryKey, queryOptions } from '@tanstack/vue-query';
import { type ProjectGateway, findDevaimFile, projectsQuery } from '#renderer/projects/index.ts';
import { markStale, runChange, watchData, watchEachData, write } from '#renderer/shared/cache/index.ts';
import type { Project, PublishedComment, ReviewPublication } from '#shared/contract';
import { FUNCTIONAL_REVIEW_ID } from '#shared/review-report.ts';
import type { ReviewGateway } from './ports.ts';

export interface ReviewData {
  queryClient: QueryClient;
  reviews: ReviewGateway;
}

// What connectReviews() watches: the publication depends on the projects and on the report in their .devaim folder.
export interface ReviewSources {
  queryClient: QueryClient;
  projects: ProjectGateway;
}

const REPORT_FILE = `reviews/${FUNCTIONAL_REVIEW_ID}.md`;

function buildPublicationKey(projectId: string) {
  return ['reviews', 'publication', projectId] as const;
}

// Where the functional review of a project would be posted, how many images it would upload, and the comment posted
// last: null when the issue is not on GitHub. Read again each time it is asked for, as the agent writes the report.
export function publicationQuery(reviews: ReviewGateway, projectId: string) {
  return queryOptions({
    queryKey: buildPublicationKey(projectId),
    queryFn: () => reviews.fetchFunctionalReviewPublication(projectId),
  });
}

// The old window reads at the moments it always has: each call reaches the main process, even while an earlier read
// is still running, and writes what it reads.
export async function readPublication({ queryClient, reviews }: ReviewData, projectId: string): Promise<ReviewPublication | null> {
  return write(queryClient, publicationQuery(reviews, projectId).queryKey, await reviews.fetchFunctionalReviewPublication(projectId));
}

// Marks stale the publication of a project when what the main process reads it from changes, whether a change, an
// event or a read brought it: the issue it is posted on, the worktree that holds the report, or the report, whose
// images it counts. Until the returned function is called.
export function connectReviews({ queryClient, projects }: ReviewSources): () => void {
  const stops = [
    watchData(queryClient, projectsQuery(projects).queryKey, findProjectsDependents),
    watchEachData(queryClient, findReport, ({ projectId }) => [buildPublicationKey(projectId)]),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

// Posts the report on the issue, or updates the comment posted before, and writes the comment to the publication. The
// main process can fail after it forgot a comment deleted on GitHub: the publication is then marked stale.
export async function publishFunctionalReview({ queryClient, reviews }: ReviewData, projectId: string): Promise<PublishedComment> {
  const { queryKey } = publicationQuery(reviews, projectId);
  const comment = await runChange(
    () => reviews.publishFunctionalReview(projectId),
    () => markStale(queryClient, [queryKey]),
  );
  queryClient.setQueryData(queryKey, (publication) => publication && { ...publication, comment });
  return comment;
}

// The report of a project among the files of the .devaim folder: the watcher keeps no other file.
function findReport(queryKey: QueryKey): { projectId: string } | null {
  const file = findDevaimFile(queryKey);
  return file?.fileName === REPORT_FILE ? file : null;
}

function findProjectsDependents(previous: Project[], next: Project[]): QueryKey[] {
  return next
    .filter((project) => {
      const before = previous.find((candidate) => candidate.id === project.id);
      return (
        before !== undefined &&
        (before.worktreePath !== project.worktreePath ||
          before.issue.source !== project.issue.source ||
          before.issue.url !== project.issue.url)
      );
    })
    .map((project) => buildPublicationKey(project.id));
}
