import type { OpencodeGateway, OpencodeSession, ProviderOAuthSession } from '#main/agents/application/ports.ts';
import { parseModelCatalog } from '#main/agents/domain/model-catalog.ts';
import type { ProviderAccount } from '#main/agents/domain/model-providers.ts';
import { buildOpencodeArgs } from '#main/agents/domain/opencode-command.ts';
import { parseMcpServerEntries, parseMcpServers } from '#main/agents/domain/opencode-mcp-servers.ts';
import { type RawIntegrationInfo, parseProviderSignInMethods } from '#main/agents/domain/provider-sign-in.ts';
import type { SessionModel } from '#main/agents/domain/session-model.ts';
import type { ProviderOAuthStatus } from '#shared/contract';
import { type CommandOptions, runCommand } from '#main/shared/infrastructure/run-command.ts';
import { createOpencodeDatabaseGate } from './opencode-database-gate.ts';
import {
  type OpencodeServerApi,
  connectExternalLogin,
  fetchSettledModelList,
  startOpencodeServerSession,
  waitForPlugins,
  withOpencodeServer,
} from './opencode-server.ts';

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

    async fetchMcpServerEntries(directory) {
      const configOutput = await withOpencodeServer(serverOptions(directory), (api) => api.get('/api/config'));
      return parseMcpServerEntries(configOutput);
    },

    async listSessions(directory, count) {
      const output = await opencode(buildOpencodeArgs(['session', 'list', '--format', 'json', '-n', String(count)]), { cwd: directory });
      return output.trim() ? (JSON.parse(output) as OpencodeSession[]) : [];
    },

    async createSession(directory, model) {
      return withOpencodeServer(serverOptions(directory), async (api) => {
        const { data } = JSON.parse(await api.post('/api/session', {})) as { data: { id: string } };
        if (model) await api.post(`/api/session/${encodeURIComponent(data.id)}/model`, { model });
        return data.id;
      });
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

    async fetchIntegrationMethods(providerId) {
      return withOpencodeServer(serverOptions(homedir), async (api) => {
        await waitForPlugins(api);
        const { data } = JSON.parse(await api.get(`/api/integration/${encodeURIComponent(providerId)}`)) as { data: RawIntegrationInfo };
        return parseProviderSignInMethods(data);
      });
    },

    async connectProviderWithKey(providerId, key, answers) {
      await withOpencodeServer(serverOptions(homedir), async (api) => {
        await waitForPlugins(api);
        await api.post(`/api/integration/${encodeURIComponent(providerId)}/connect/key`, {
          key,
          ...(answers && Object.keys(answers).length > 0 ? { answer: answers } : {}),
        });
      });
    },

    async startProviderOAuth(providerId, methodId, answers): Promise<ProviderOAuthSession> {
      const session = await startOpencodeServerSession(serverOptions(homedir));
      const encodedProvider = encodeURIComponent(providerId);
      try {
        await waitForPlugins(session.api);
        const { data } = JSON.parse(
          await session.api.post(`/api/integration/${encodedProvider}/connect/oauth`, {
            methodID: methodId,
            ...(answers && Object.keys(answers).length > 0 ? { answer: answers } : {}),
          }),
        ) as {
          data: {
            attemptID: string;
            url: string;
            instructions: string;
            mode: 'auto' | 'code';
            paste?: boolean;
            time: { expires: number };
          };
        };
        const attemptPath = `/api/integration/${encodedProvider}/connect/oauth/${encodeURIComponent(data.attemptID)}`;
        return {
          attempt: {
            attemptId: data.attemptID,
            providerId,
            url: data.url,
            instructions: data.instructions,
            mode: data.mode,
            paste: Boolean(data.paste),
            expiresAt: data.time.expires,
          },
          async poll() {
            const { data: statusData } = JSON.parse(await session.api.get(attemptPath)) as {
              data: { status: 'pending' | 'complete' | 'expired' | 'failed'; message?: string };
            };
            if (statusData.status === 'failed') {
              return { status: 'failed', message: statusData.message ?? 'Authentication failed.' } satisfies ProviderOAuthStatus;
            }
            return { status: statusData.status };
          },
          async complete(code) {
            await session.api.post(`${attemptPath}/complete`, { code });
          },
          async cancel() {
            await session.api.delete(attemptPath).catch(() => {});
          },
          close: session.close,
        };
      } catch (error) {
        session.close();
        throw error;
      }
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
