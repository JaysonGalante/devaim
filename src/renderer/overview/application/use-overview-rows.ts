import { type Ref, computed, watch } from 'vue';
import { describeIssueReference, useProjectTypes } from '#renderer/projects/index.ts';
import { useClock, useLanguage } from '#renderer/shared/i18n/index.ts';
import type { ProjectTypeLabels } from '#shared/contract';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';
import { findPullRequest } from '../domain/live-status.ts';
import type { OverviewRow } from '../domain/overview-row.ts';
import { describeRow } from './describe-row.ts';
import type { ProjectLiveStatus } from './use-live-statuses.ts';

// The rows of the Overview, in the order of the statuses, as time goes by. Undefined until the statuses are read once.
export function useOverviewRows(
  getStatuses: () => readonly ProjectLiveStatus[] | undefined,
): Readonly<Ref<readonly OverviewRow[] | undefined>> {
  const language = useLanguage();
  const projectTypes = useProjectTypes();
  const { now, tick } = useClock();
  watch(getStatuses, tick, { flush: 'sync' });
  return computed(() => {
    const labels = projectTypes.value;
    if (!labels) return undefined;
    return getStatuses()?.map(({ project, status }) => ({
      project,
      status,
      about: describeProject({ project, status }, labels),
      words: describeRow(status, language, now.value),
    }));
  });
}

// Its type and its issue, as in the sidebar, then the pull request that its status is about.
function describeProject({ project, status }: ProjectLiveStatus, labels: ProjectTypeLabels): Text {
  const pullRequest = findPullRequest(status);
  return joinTexts(
    [
      text(labels[project.type].label),
      describeIssueReference(project.issue),
      ...(pullRequest ? [text('overview.screen.pullRequest', { number: pullRequest.number })] : []),
    ],
    ' · ',
  );
}
