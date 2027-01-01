import fs from 'node:fs';
import path from 'node:path';
import type { ProviderSelection } from '#main/agents/domain/opencode-config.ts';
import { PROMPT_OFFER_TOOL, PROMPT_READ_TOOL } from '#main/quick-prompts/domain/prompt-tools.ts';
import { applicationDefaultCredentialsPath } from './google-cloud-cli.ts';

export function buildReadOnlyPromptConfig(pluginUrl: string, instructionsPath: string, models: ProviderSelection, model: string | null) {
  return JSON.stringify({
    providers: models.providers,
    policies: [...models.policies, { action: 'mcp.use', resource: '*', effect: 'deny' }],
    ...(model && { model }),
    plugins: ['-opencode.config.mcp', pluginUrl],
    instructions: [instructionsPath],
    permissions: [
      { action: '*', resource: '*', effect: 'deny' },
      { action: PROMPT_READ_TOOL, resource: '*', effect: 'ask' },
      { action: PROMPT_OFFER_TOOL, resource: '*', effect: 'allow' },
    ],
    update: 'disable',
    share: 'disabled',
    formatter: false,
    lsp: false,
    snapshots: false,
  });
}

export function buildIsolatedPromptEnvironment({
  directory,
  homedir,
  environment,
  inherited,
}: {
  directory: string;
  homedir: string;
  environment: Record<string, string>;
  inherited: NodeJS.ProcessEnv;
}): NodeJS.ProcessEnv {
  const configHome = path.join(directory, 'config');
  const home = path.join(directory, 'home');
  const credentials = applicationDefaultCredentialsPath(homedir, { ...inherited, ...environment });
  return {
    ...Object.fromEntries(Object.entries(inherited).filter(([key]) => !key.startsWith('OPENCODE_'))),
    ...environment,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: configHome,
    // The credentials and history live in OpenCode's database. Only the executable configuration is isolated.
    XDG_DATA_HOME: inherited.XDG_DATA_HOME || path.join(homedir, '.local', 'share'),
    OPENCODE_DB: environment.OPENCODE_DB ?? inherited.OPENCODE_DB,
    OPENCODE_DISABLE_CHANNEL_DB: environment.OPENCODE_DISABLE_CHANNEL_DB ?? inherited.OPENCODE_DISABLE_CHANNEL_DB,
    ...(fs.existsSync(credentials) && { GOOGLE_APPLICATION_CREDENTIALS: credentials }),
    XDG_STATE_HOME: path.join(directory, 'state'),
    XDG_CACHE_HOME: path.join(directory, 'cache'),
    OPENCODE_CONFIG_DIR: configHome,
    OPENCODE_CONFIG_PROJECT_DISABLE: '1',
    OPENCODE_DISABLE_CLAUDE_CODE: '1',
  };
}
