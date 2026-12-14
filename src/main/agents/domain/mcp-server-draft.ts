import type { McpServerDraft, McpServerDraftProblem } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import type { TranslationParams } from '#shared/i18n/translate.ts';
import { parseCommandLine } from './command-line.ts';
import type { McpConfig } from './opencode-config.ts';

export const MCP_SERVER_NAME_PATTERN = '\\w[\\w.-]*';

const SERVER_NAME = new RegExp(`^${MCP_SERVER_NAME_PATTERN}$`);
const REMOTE_URL = /^https?:\/\//i;
const BARE_HOST = /^(?:localhost|[a-z\d-]+(?:\.[a-z\d-]+)+)(?::\d+)?(?:\/\S*)?$/i;
const ENVIRONMENT_ASSIGNMENT = /^[a-z_]\w*=/i;

export class McpServerDraftError extends UserFacingError {
  readonly field: McpServerDraftProblem['field'];

  constructor(field: McpServerDraftProblem['field'], key: string, params: TranslationParams = {}) {
    super(key, params);
    this.field = field;
  }
}

export function buildMcpServer(
  { name, target }: McpServerDraft,
  { homeDirectory, configPath }: { homeDirectory: string; configPath: string },
): { name: string; config: McpConfig } {
  const serverName = name.trim();
  const serverTarget = target.trim();
  if (!SERVER_NAME.test(serverName))
    throw new McpServerDraftError(
      'name',
      'Start the name of the server with a letter, a digit or an underscore, then use letters, digits, dots, dashes or underscores.',
    );
  if (!serverTarget) throw new McpServerDraftError('target', 'Enter the URL of a remote server, or the command of a local one.');
  if (REMOTE_URL.test(serverTarget)) return { name: serverName, config: buildRemoteConfig(serverTarget) };
  if (BARE_HOST.test(serverTarget))
    throw new McpServerDraftError('target', '{target} looks like a web address. Start it with https:// to add a remote server.', {
      target: serverTarget,
    });
  const command = parseCommandLine(serverTarget, homeDirectory);
  if (!command) throw new McpServerDraftError('target', 'Close the quotes of the command, and do not end it with a backslash.');
  if (ENVIRONMENT_ASSIGNMENT.test(command[0] ?? ''))
    throw new McpServerDraftError(
      'target',
      'devaim cannot set environment variables for a server. Add {name} under "mcp" in {path} by hand, with its variables under "environment".',
      { name: serverName, path: configPath },
    );
  return { name: serverName, config: { type: 'local', command } };
}

function buildRemoteConfig(url: string): McpConfig {
  if (!URL.canParse(url)) throw new McpServerDraftError('target', '{url} is not a valid URL.', { url });
  return { type: 'remote', url };
}
