import { useQueryClient } from '@tanstack/vue-query';
import { type Ref, inject } from 'vue';
import { startTerminal } from '#renderer/agents/index.ts';
import { type SessionScreen, TERMINAL_GATEWAY, type TerminalSession, useTerminalSession } from '#renderer/terminals/index.ts';

export type SessionOfReview = Omit<TerminalSession, 'kind' | 'run'> & {
  // Runs the review from the start. The session that runs stops first.
  readonly run: () => Promise<void>;
};

// The OpenCode session of a review of a project, in the terminal that the screen shows.
export function useReviewSession(projectId: string, reviewId: string, screen: Readonly<Ref<SessionScreen | null>>): SessionOfReview {
  const terminals = inject(TERMINAL_GATEWAY);
  if (!terminals) throw new Error('The terminals gateway is not provided: createRendererApp() provides it.');
  const data = { queryClient: useQueryClient(), terminals };
  const { state, status, run, restart, input, resize } = useTerminalSession(screen, {
    projectId,
    start: (request) => startTerminal(data, request),
  });
  return { state, status, run: () => run(`review:${reviewId}`), restart, input, resize };
}
