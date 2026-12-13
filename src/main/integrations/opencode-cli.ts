import path from 'node:path';
import type { OpencodeGateway, OpencodeSession } from '#main/agents/application/ports.ts';
import { parseModelCatalog } from '#main/agents/domain/model-catalog.ts';
import type { ProviderCatalogEntry, ProviderCredential } from '#main/agents/domain/model-providers.ts';
import type { McpConfig } from '#main/agents/domain/opencode-config.ts';
import { readJsonFile } from '#main/shared/infrastructure/json-file.ts';
import { type CommandOptions, runCommand } from '#main/shared/infrastructure/run-command.ts';

export function createOpencodeCli({
  binaryPath,
  homedir,
  environment,
}: {
  binaryPath: string;
  homedir: string;
  environment: () => Record<string, string>;
}): OpencodeGateway {
  const dataHome = process.env.XDG_DATA_HOME || path.join(homedir, '.local', 'share');
  const opencode = (args: string[], { cwd, env }: CommandOptions = {}) =>
    runCommand(binaryPath, args, { cwd, env: { ...environment(), ...env } });

  return {
    binaryPath,
    environment,

    async listModels(configContent) {
      return parseModelCatalog(await opencode(['models', '--verbose'], { env: { OPENCODE_CONFIG_CONTENT: configContent } }));
    },

    async fetchMcpServers(directory) {
      const config = JSON.parse(await opencode(['debug', 'config'], { cwd: directory })) as { mcp?: Record<string, McpConfig> };
      return config.mcp ?? {};
    },

    async listSessions(directory, count) {
      const output = await opencode(['session', 'list', '--format', 'json', '-n', String(count)], { cwd: directory });
      return output.trim() ? (JSON.parse(output) as OpencodeSession[]) : [];
    },

    async deleteSession(sessionId, directory) {
      await opencode(['session', 'delete', sessionId], { cwd: directory });
    },

    async logOut(providerId) {
      await opencode(['auth', 'logout', providerId]);
    },

    readCredentials: () => readJsonFile<Record<string, ProviderCredential>>(path.join(dataHome, 'opencode', 'auth.json'), {}),
    readProviderCatalog: () =>
      readJsonFile<Record<string, ProviderCatalogEntry>>(path.join(homedir, '.cache', 'opencode', 'models.json'), {}),
  };
}
