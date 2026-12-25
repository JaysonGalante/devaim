import { type Ref, inject } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import { useAgentStatus } from '#renderer/projects/index.ts';
import { type InvestigationStatus, toInvestigationStatus } from '../domain/investigation-status.ts';

export interface Investigation {
  // What the agent last said of its investigation. Null when it said nothing, undefined until its file was read once.
  readonly status: Readonly<Ref<InvestigationStatus | null | undefined>>;
  // Whether the agent writes its file now: the status is the one before.
  readonly isBeingWritten: Readonly<Ref<boolean>>;
  // Why the last read failed, null once one works, and how many failed so far.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  // Opens a link of the details of a fix in the browser.
  readonly openLink: (url: string) => void;
}

// The investigation of a bug, as its agent describes it. It is read each time its tab shows, and follows the agent.
export function useInvestigation(projectId: string, isShown: () => boolean): Investigation {
  const desktop = inject(DESKTOP_GATEWAY);
  if (!desktop) throw new Error('The desktop gateway is not provided: createRendererApp() provides it.');
  return {
    ...useAgentStatus(projectId, 'investigation-status.json', { toStatus: toInvestigationStatus, isShown }),
    openLink: (url) => {
      void desktop.openExternal(url);
    },
  };
}
