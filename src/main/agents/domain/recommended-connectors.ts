import type { MessageKey } from '#shared/i18n/translate.ts';
import type { McpConfig } from './opencode-config.ts';

export interface RecommendedConnector {
  id: string;
  name: MessageKey;
  description: MessageKey;
  config: McpConfig;
}

export const RECOMMENDED_CONNECTORS: RecommendedConnector[] = [
  {
    id: 'playwright',
    name: 'domain.recommendedConnectors.playwright.name',
    description: 'domain.recommendedConnectors.playwright.description',
    config: { type: 'local', command: ['npx', '-y', '@playwright/mcp@0.0.87'] },
  },
  {
    id: 'chrome-devtools',
    name: 'domain.recommendedConnectors.chromeDevtools.name',
    description: 'domain.recommendedConnectors.chromeDevtools.description',
    config: { type: 'local', command: ['npx', '-y', 'chrome-devtools-mcp@1.16.0'] },
  },
];

export function findRecommendedConnector(id: string): RecommendedConnector {
  const connector = RECOMMENDED_CONNECTORS.find((candidate) => candidate.id === id);
  if (!connector) throw new Error(`Unknown recommended connector ${id}.`);
  return connector;
}
