import type { ConnectorSummary, McpServerSummary, RecommendedConnectorSummary } from '#shared/contract';
import { generateNumber } from './sequence.ts';

// A command-line tool that the agent of a project can use, on.
export function generateConnector(overrides: Partial<ConnectorSummary> = {}): ConnectorSummary {
  const number = generateNumber();
  return {
    id: `cli:tool-${number}`,
    kind: 'cli',
    name: `Tool ${number}`,
    origin: 'domain.connectors.fromCommandLine',
    description: 'domain.connectors.gh.description',
    enabled: true,
    ...overrides,
  };
}

// A remote MCP server of the global OpenCode config, on, that devaim can edit and the user can sign in to.
export function generateMcpServer(overrides: Partial<McpServerSummary> = {}): McpServerSummary {
  const name = overrides.name ?? `server-${generateNumber()}`;
  const target = `https://${name}.example/mcp`;
  return {
    name,
    origin: 'OpenCode',
    type: 'remote',
    target,
    editTarget: target,
    isEditable: true,
    sourcePath: null,
    isEnabled: true,
    canAuthenticate: true,
    ...overrides,
  };
}

// The two connectors devaim recommends, Playwright added and Chrome DevTools not, as the main process lists them.
export function generateRecommendedConnectors({ isPlaywrightAdded = true, isChromeAdded = false } = {}): RecommendedConnectorSummary[] {
  return [
    {
      id: 'playwright',
      name: 'domain.recommendedConnectors.playwright.name',
      description: 'domain.recommendedConnectors.playwright.description',
      isAdded: isPlaywrightAdded,
    },
    {
      id: 'chrome-devtools',
      name: 'domain.recommendedConnectors.chromeDevtools.name',
      description: 'domain.recommendedConnectors.chromeDevtools.description',
      isAdded: isChromeAdded,
    },
  ];
}
