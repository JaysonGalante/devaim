import fs from 'node:fs/promises';
import type { OpencodeGateway, OpencodeSession, ProviderOAuthSession } from '#main/agents/application/ports.ts';
import { parseModelCatalog } from '#main/agents/domain/model-catalog.ts';
import type { ProviderAccount } from '#main/agents/domain/model-providers.ts';
import { buildOpencodeArgs } from '#main/agents/domain/opencode-command.ts';
import { parseMcpServerEntries, parseMcpServers } from '#main/agents/domain/opencode-mcp-servers.ts';
import { parseProviderSignInMethods } from '#main/agents/domain/provider-sign-in.ts';
import type { ProviderOAuthStatus } from '#shared/contract';
import { type CommandOptions, runCommand } from '#main/shared/infrastructure/run-command.ts';
import { createOpencodeDatabaseGate } from './opencode-database-gate.ts';
import { createOpencodeHelperServer } from './opencode-helper-server.ts';
import {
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
  const helper = createOpencodeHelperServer({
    environment,
    start: (helperEnvironment) => startOpencodeServerSession(serverOptions(homedir, helperEnvironment)),
  });
  // The folder of a call, as OpenCode names the folder that it runs in: by its real path. It fails for a missing folder.
  const findLocation = async (directory: string) => ({ directory: await fs.realpath(directory) });
  // OpenCode keeps the config of each folder that it reads, and misses some of its edits, such as those of a symlink. So
  // devaim makes it forget the folder before each read. A sign-in that waits for the browser stays, unlike with a reload,
  // unless the folder is the home folder. The call can fail, as with a plugin of the user that fails to clean up: devaim
  // then replaces the helper, as a new one has read nothing.
  const fetchConfig = async (directory: string) => {
    const location = await findLocation(directory);
    await helper.use((api) => api.debug.location.evict({ location })).catch(() => helper.replace('a folder that OpenCode did not forget'));
    return helper.use((api) => api.config.get({ location }));
  };
  const waitForDatabase = () => databaseGate.waitForSetUp(() => helper.use(async () => {}));
  const opencode = async (args: string[], { cwd, env }: CommandOptions = {}) => {
    await waitForDatabase();
    return runCommand(binaryPath, args, { cwd, env: { ...environment(), ...env } });
  };

  return {
    binaryPath,
    environment,
    waitForDatabase,

    async listModels(configContent, { refresh } = { refresh: false }) {
      if (refresh) helper.replace('refresh of the models');
      return parseModelCatalog(await helper.use(fetchSettledModelList, configContent));
    },

    async fetchMcpServers(directory) {
      return parseMcpServers(await fetchConfig(directory));
    },

    async fetchMcpServerEntries(directory) {
      return parseMcpServerEntries(await fetchConfig(directory));
    },

    async listSessions(directory, count) {
      const output = await opencode(buildOpencodeArgs(['session', 'list', '--format', 'json', '-n', String(count)]), { cwd: directory });
      return output.trim() ? (JSON.parse(output) as OpencodeSession[]) : [];
    },

    async createSession(directory, model) {
      return withOpencodeServer(serverOptions(directory), async (api) => {
        const session = await api.session.create();
        if (model) await api.session.switchModel({ sessionID: session.id, model });
        return session.id;
      });
    },

    async deleteSession(sessionId, directory) {
      await opencode(buildOpencodeArgs(['session', 'delete', sessionId]), { cwd: directory });
    },

    async updateSessionModel(sessionId, buildModel) {
      return withOpencodeServer(serverOptions(homedir), async (api) => {
        const model = buildModel((await api.session.get({ sessionID: sessionId })).model ?? null);
        if (model) await api.session.switchModel({ sessionID: sessionId, model });
        return model;
      });
    },

    async moveSession(sessionId, directory) {
      await withOpencodeServer(serverOptions(homedir), (api) => api.session.move({ sessionID: sessionId, directory }));
    },

    async listProviderAccounts() {
      const output = await opencode(buildOpencodeArgs(['auth', 'list', '--format', 'json']), { cwd: homedir });
      return output.trim() ? (JSON.parse(output) as ProviderAccount[]) : [];
    },

    async fetchIntegrationMethods(providerId) {
      return helper.use(async (api) => {
        await waitForPlugins(api);
        const { data } = await api.integration.get({ integrationID: providerId });
        return parseProviderSignInMethods(data);
      });
    },

    async connectProviderWithKey(providerId, key, answers) {
      await helper.use(async (api) => {
        await waitForPlugins(api);
        await api.integration.connect.key({
          integrationID: providerId,
          key,
          ...(answers && Object.keys(answers).length > 0 ? { answer: answers } : {}),
        });
      });
    },

    async startProviderOAuth(providerId, methodId, answers): Promise<ProviderOAuthSession> {
      const { run, release } = await helper.lease();
      try {
        const { data } = await run(async (api) => {
          await waitForPlugins(api);
          return api.integration.oauth.connect({
            integrationID: providerId,
            methodID: methodId,
            ...(answers && Object.keys(answers).length > 0 ? { answer: answers } : {}),
          });
        });
        const attempt = { integrationID: providerId, attemptID: data.attemptID };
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
            const { data: statusData } = await run((api) => api.integration.oauth.status(attempt));
            if (statusData.status === 'failed') {
              return { status: 'failed', message: statusData.message ?? 'Authentication failed.' } satisfies ProviderOAuthStatus;
            }
            return { status: statusData.status };
          },
          async complete(code) {
            await run((api) => api.integration.oauth.complete({ ...attempt, code }));
          },
          async cancel() {
            await run((api) => api.integration.oauth.cancel(attempt)).catch(() => {});
          },
          close: release,
        };
      } catch (error) {
        release();
        throw error;
      }
    },

    connectExternalLogin(providerId, methodId) {
      return helper.use((api) => connectExternalLogin(api, { providerId, methodId }));
    },

    async logOut(providerId, credentialIds) {
      for (const credentialId of credentialIds)
        await opencode(buildOpencodeArgs(['auth', 'logout', providerId, credentialId]), { cwd: homedir });
    },

    close: () => helper.close(),
  };
}
