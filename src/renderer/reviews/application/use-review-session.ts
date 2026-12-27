import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject } from 'vue';
import { startTerminal } from '#renderer/agents/index.ts';
import { PROJECT_GATEWAY, devaimFileQuery } from '#renderer/projects/index.ts';
import { type SessionScreen, TERMINAL_GATEWAY, type TerminalSession, useTerminalSession } from '#renderer/terminals/index.ts';
import { buildReviewActivityFile, parseAgentActivity } from '#shared/agent-activity.ts';
import type { SessionState } from '../domain/review-list.ts';

export type SessionOfReview = Omit<TerminalSession, 'kind' | 'state' | 'run' | 'start'> & {
  readonly state: Readonly<Ref<SessionState>>;
  // Runs the review from the start. The session that runs stops first.
  readonly run: () => Promise<void>;
};

// The OpenCode session of a review of a project, in the terminal that the screen shows. OpenCode stays open once its agent
// has finished, so a file of the review tells whether it works.
export function useReviewSession(projectId: string, reviewId: string, screen: Readonly<Ref<SessionScreen | null>>): SessionOfReview {
  const terminals = inject(TERMINAL_GATEWAY);
  if (!terminals) throw new Error('The terminals gateway is not provided: createRendererApp() provides it.');
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const data = { queryClient: useQueryClient(), terminals };
  const { data: activity, refetch: readActivity } = useQuery({
    ...devaimFileQuery(projects, projectId, buildReviewActivityFile(reviewId)),
    enabled: false,
  });
  const {
    state: terminalState,
    status,
    run,
    restart,
    input,
    resize,
  } = useTerminalSession(screen, {
    projectId,
    start: async (request) => {
      const result = await startTerminal(data, request);
      // devaim has just written it for this start. The end of the last run must not show.
      await readActivity();
      return result;
    },
  });
  const state = computed(() =>
    terminalState.value === 'running' && !parseAgentActivity(activity.value).isWorking ? 'ended' : terminalState.value,
  );
  return { state, status, run: () => run(`review:${reviewId}`), restart, input, resize };
}
