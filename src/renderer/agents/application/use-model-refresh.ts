import { useQueryClient } from '@tanstack/vue-query';
import { inject } from 'vue';
import { AGENT_GATEWAY } from './ports.ts';
import { refreshModels } from './queries.ts';

// Has OpenCode list the models again, for a sign-in made outside devaim, such as the one of Claude Code. Nothing waits for
// it: every screen that shows the models follows them. When it fails, they stay as they are.
export function useModelRefresh(): () => void {
  const agents = inject(AGENT_GATEWAY);
  if (!agents) throw new Error('The agents gateway is not provided: createRendererApp() provides it.');
  const data = { queryClient: useQueryClient(), agents };
  return () => {
    refreshModels(data).catch(() => undefined);
  };
}
