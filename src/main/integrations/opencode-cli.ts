import type { OpencodeGateway, OpencodeSession } from '#main/agents/application/ports.ts';
import { parseModelCatalog } from '#main/agents/domain/model-catalog.ts';
import type { ProviderAccount } from '#main/agents/domain/model-providers.ts';
import { buildOpencodeArgs } from '#main/agents/domain/opencode-command.ts';
import { parseMcpServers } from '#main/agents/domain/opencode-mcp-servers.ts';
import type { SessionModel } from '#main/agents/domain/session-model.ts';
import { type CommandOptions, runCommand } from '#main/shared/infrastructure/run-command.ts';
import { createOpencodeDatabaseGate } from './opencode-database-gate.ts';
import { type OpencodeServerApi, connectExternalLogin, fetchSettledModelList, withOpencodeServer } from './opencode-server.ts';

export function createOpencodeCli({
  binaryPath,
  homedir,
  environment,
}: {
  binaryPath: string;
  homedir: string;
  environment: () => Record<string, string>;
}): OpencodeGateway {
  const databaseGate = createOpencodeDatabaseGate();
  const serverOptions = (cwd: string, env = environment()) => ({ binaryPath, cwd, env, databaseGate });
  const waitForDatabase = () => databaseGate.waitForSetUp(() => withOpencodeServer(serverOptions(homedir), async () => {}));
  const opencode = async (args: string[], { cwd, env }: CommandOptions = {}) => {
    await waitForDatabase();
    return runCommand(binaryPath, args, { cwd, env: { ...environment(), ...env } });
  };

  return {
    binaryPath,
    environment,
    waitForDatabase,

    async listModels(configContent) {
      const env = { ...environment(), OPENCODE_CONFIG_CONTENT: configContent };
      return parseModelCatalog(await withOpencodeServer(serverOptions(homedir, env), fetchSettledModelList));
    },

    async fetchMcpServers(directory) {
      const configOutput = await withOpencodeServer(serverOptions(directory), (api) => api.get('/api/config'));
      return parseMcpServers(configOutput);
    },

    async listSessions(directory, count) {
      const output = await opencode(buildOpencodeArgs(['session', 'list', '--format', 'json', '-n', String(count)]), { cwd: directory });
      return output.trim() ? (JSON.parse(output) as OpencodeSession[]) : [];
    },

    async deleteSession(sessionId, directory) {
      await opencode(buildOpencodeArgs(['session', 'delete', sessionId]), { cwd: directory });
    },

    async updateSessionModel(sessionId, buildModel) {
      return withOpencodeServer(serverOptions(homedir), async (api) => {
        const model = buildModel(await readSessionModel(api, sessionId));
        if (model) await api.post(`/api/session/${encodeURIComponent(sessionId)}/model`, { model });
        return model;
      });
    },

    async moveSession(sessionId, directory) {
      await withOpencodeServer(serverOptions(homedir), async (api) => {
        await api.post(`/api/session/${encodeURIComponent(sessionId)}/move`, { directory });
      });
    },

    async listProviderAccounts() {
      const output = await opencode(buildOpencodeArgs(['auth', 'list', '--format', 'json']), { cwd: homedir });
      return output.trim() ? (JSON.parse(output) as ProviderAccount[]) : [];
    },

    connectExternalLogin(providerId, methodId) {
      return withOpencodeServer(serverOptions(homedir), (api) => connectExternalLogin(api, { providerId, methodId }));
    },

    async logOut(providerId, credentialIds) {
      for (const credentialId of credentialIds)
        await opencode(buildOpencodeArgs(['auth', 'logout', providerId, credentialId]), { cwd: homedir });
    },
  };
}

async function readSessionModel(api: OpencodeServerApi, sessionId: string): Promise<SessionModel | null> {
  const { data } = JSON.parse(await api.get(`/api/session/${encodeURIComponent(sessionId)}`)) as { data: { model?: SessionModel } };
  return data.model ?? null;
}
