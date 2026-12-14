import type { PolicyStatement } from './opencode-config.ts';

const DENIED_ACTIONS = ['provider.use', 'websearch.use'];

export function buildProviderPolicies(disabledProviderIds: string[]): PolicyStatement[] {
  return disabledProviderIds.flatMap((providerId) =>
    DENIED_ACTIONS.map((action) => ({ action, resource: providerId, effect: 'deny' as const })),
  );
}
