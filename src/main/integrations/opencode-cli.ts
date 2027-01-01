import fs from 'node:fs/promises';
import type { OpencodeGateway, ProviderOAuthSession } from '#main/agents/application/ports.ts';
import { parseModelCatalog } from '#main/agents/domain/model-catalog.ts';
import { parseProviderAccounts } from '#main/agents/domain/model-providers.ts';
import { parseMcpServerEntries, parseMcpServers } from '#main/agents/domain/opencode-mcp-servers.ts';
import { parseProviderSignInMethods } from '#main/agents/domain/provider-sign-in.ts';
import type { ProviderOAuthStatus } from '#shared/contract';
import { type OpencodeDatabaseGate, createOpencodeDatabaseGate } from './opencode-database-gate.ts';
import { createOpencodeHelperServer } from './opencode-helper-server.ts';
import { listWaitingMessages } from './opencode-conversation.ts';
import { connectExternalLogin, fetchSettledModelList, startOpencodeServerSession, waitForPlugins } from './opencode-server.ts';
import { createSharedReads } from './shared-reads.ts';

export function createOpencodeCli({
  binaryPath,
  homedir,
  environment,
  fetchInitialConfigContent,
  databaseGate = createOpencodeDatabaseGate(),
}: {
  binaryPath: string;
  homedir: string;
  environment: () => Record<string, string>;
  fetchInitialConfigContent: () => Promise<string>;
  // Shared with the servers of the agents, which use the same database.
  databaseGate?: OpencodeDatabaseGate;
}): OpencodeGateway {
  const helper = createOpencodeHelperServer({
    environment,
    fetchInitialConfigContent,
    start: (helperEnvironment) => startOpencodeServerSession({ binaryPath, cwd: homedir, env: helperEnvironment, databaseGate }),
  });
  // The folder of a call, as OpenCode names the folder that it runs in: by its real path. It fails for a missing folder,
  // where OpenCode would create a session.
  const findLocation = async (directory: string) => ({ directory: await fs.realpath(directory) });
  // OpenCode keeps the config and the project of each folder that it reads. It misses some changes, such as an edit of a
  // symlinked config, or a new origin in Git. So devaim makes it forget the folder before each read. A sign-in that waits
  // for the browser stays, unlike with a reload, unless the folder is the home folder. The call can fail, as with a plugin
  // of the user that fails to clean up: devaim then replaces the helper, as a new one has read nothing.
  const findFreshLocation = async (directory: string) => {
    const location = await findLocation(directory);
    await helper.use((api) => api.debug.location.evict({ location })).catch(() => helper.replace('a folder that OpenCode did not forget'));
    return location;
  };
  // Settings and an agent that starts can ask for the same data at the same time.
  const shareRead = createSharedReads();
  const fetchConfig = (directory: string) =>
    shareRead(`config of ${directory}`, async (markSent) => {
      const location = await findFreshLocation(directory);
      return helper.use((api) => {
        markSent();
        return api.config.get({ location });
      });
    });

  return {
    binaryPath,
    environment,
    waitForDatabase: () => databaseGate.waitForSetUp(() => helper.use(async () => {})),

    async listModels(configContent, { refresh } = { refresh: false }) {
      if (refresh) helper.refresh();
      return parseModelCatalog(await helper.use(fetchSettledModelList, configContent));
    },

    async fetchMcpServers(directory) {
      return parseMcpServers(await fetchConfig(directory));
    },

    async fetchMcpServerEntries(directory) {
      return parseMcpServerEntries(await fetchConfig(directory));
    },

    listSessions(directory, count) {
      return shareRead(`last ${count} sessions of ${directory}`, async (markSent) => {
        const location = await findFreshLocation(directory);
        return helper.use(async (api) => {
          markSent();
          const { project } = await api.location.get({ location });
          const { data: sessions } = await api.session.list({ project: project.id, parentID: null, order: 'desc', limit: count });
          return sessions.map((session) => ({
            id: session.id,
            title: session.title,
            updated: session.time.updated,
            directory: session.location.directory,
          }));
        });
      });
    },

    async createSession(directory, model) {
      const location = await findLocation(directory);
      return helper.use(async (api) => {
        const session = await api.session.create({ location });
        if (model) await api.session.switchModel({ sessionID: session.id, model });
        return session.id;
      });
    },

    async deleteSession(sessionId) {
      await helper.use((api) => api.session.remove({ sessionID: sessionId }));
    },

    updateSessionModel(sessionId, buildModel) {
      return helper.use(async (api) => {
        const model = buildModel((await api.session.get({ sessionID: sessionId })).model ?? null);
        if (model) await api.session.switchModel({ sessionID: sessionId, model });
        return model;
      });
    },

    async moveSession(sessionId, directory) {
      await helper.use((api) => api.session.move({ sessionID: sessionId, directory }));
    },

    listQueuedRequests(sessionID) {
      return helper.use(async (api) => {
        const inbox = await api.session.inbox.list({ sessionID });
        return listWaitingMessages(inbox).flatMap(({ request }) => request?.kind ?? []);
      });
    },

    listProviderAccounts() {
      return shareRead('sign-ins', (markSent) =>
        helper.use(async (api) => {
          await waitForPlugins(api);
          markSent();
          const { data } = await api.integration.list();
          return parseProviderAccounts(data);
        }),
      );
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

    async logOut(credentialIds) {
      await helper.use(async (api) => {
        for (const credentialID of credentialIds) await api.credential.remove({ credentialID });
      });
    },

    close: () => helper.close(),
  };
}
