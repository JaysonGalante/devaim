import type { McpConfig } from './opencode-config.ts';

export interface RecommendedConnector {
  id: string;
  name: string;
  description: string;
  config: McpConfig;
}

export const RECOMMENDED_CONNECTORS: RecommendedConnector[] = [
  {
    id: 'playwright',
    name: 'Browser (Playwright)',
    description:
      'The agent opens its own browser window, clicks, types and reads the pages. Safe for testing: it does not use your logins.',
    config: { type: 'local', command: ['npx', '-y', '@playwright/mcp@0.0.87'] },
  },
  {
    id: 'chrome-devtools',
    name: 'Chrome (DevTools)',
    description: 'The agent drives a Chrome window and inspects the page, the console and the network, as Claude in Chrome does.',
    config: { type: 'local', command: ['npx', '-y', 'chrome-devtools-mcp@1.16.0'] },
  },
];

export function findRecommendedConnector(id: string): RecommendedConnector {
  const connector = RECOMMENDED_CONNECTORS.find((candidate) => candidate.id === id);
  if (!connector) throw new Error(`Unknown recommended connector ${id}.`);
  return connector;
}
