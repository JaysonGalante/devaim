import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { OpencodeGateway } from '#main/agents/application/ports.ts';
import { listCredentialIds } from '#main/agents/domain/model-providers.ts';
import { itParam } from '#test-support/it-param.ts';
import { startMcpServerWithSignIn } from '#test-support/mcp-server-with-sign-in.ts';
import { BUNDLED_OPENCODE } from '#test-support/opencode-api-spec.ts';
import { OPENCODE_PROGRAMS, type OpencodeHome, createOpencodeHome, writeMcpPlugin } from '#test-support/opencode-home.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { waitForPlugins } from './opencode-server.ts';

const OPTIONS = { timeout: 30_000 };
const SIGN_IN_POLL_MS = 50;

type AgentServer = Awaited<ReturnType<OpencodeHome['startAgentServer']>>;

// The providers with a sign-in. The machine of the tests may give OpenCode others, through its environment variables.
const listSignedIn = async (opencode: OpencodeGateway) => {
  const accounts = await opencode.listProviderAccounts();
  return accounts.flatMap(({ id }) => (listCredentialIds(accounts, id).length > 0 ? [id] : [])).sort();
};

describe('the sign-ins on the helper server', () => {
  itParam(
    'are the ones that an agent makes, from the first call on, until devaim signs out of them, on ${value.name}',
    OPENCODE_PROGRAMS,
    async ({ binaryPath }) => {
      const { opencode, startAgentServer } = createOpencodeHome(binaryPath, {
        DEVAIM_FAKE_OPENCODE_ACCOUNTS: path.join(createTemporaryDirectory(), 'accounts.json'),
      });
      const agent = await startAgentServer();
      await waitForPlugins(agent);
      await agent.integration.connect.key({ integrationID: 'groq', key: 'gsk-test' });
      const onFirstCall = await listSignedIn(opencode);
      await agent.integration.connect.key({ integrationID: 'mistral', key: 'sk-test' });
      const afterSignIn = await listSignedIn(opencode);

      await opencode.logOut(listCredentialIds(await opencode.listProviderAccounts(), 'groq'));

      const { data: ofAgent } = await agent.integration.get({ integrationID: 'groq' });
      assert.deepEqual(
        { onFirstCall, afterSignIn, afterSignOut: await listSignedIn(opencode), ofAgent: ofAgent.connections },
        { onFirstCall: ['groq'], afterSignIn: ['groq', 'mistral'], afterSignOut: ['mistral'], ofAgent: [] },
      );
    },
    OPTIONS,
  );

  itParam(
    'leave out the one of an MCP server ${value.title}, which the agent has, on the bundled OpenCode',
    [
      {
        title: 'of the config of the user',
        writeConfig(configDirectory: string, server: object) {
          fs.writeFileSync(path.join(configDirectory, 'opencode.json'), JSON.stringify({ mcp: { servers: { acme: server } } }));
        },
      },
      {
        title: 'that a plugin of the user adds, with a policy that allows it',
        writeConfig(configDirectory: string, server: object) {
          const policies = [{ action: 'mcp.use', resource: '*', effect: 'allow' }];
          fs.writeFileSync(path.join(configDirectory, 'opencode.json'), JSON.stringify({ policies }));
          writeMcpPlugin(configDirectory, 'acme', server);
        },
      },
    ],
    async ({ writeConfig }) => {
      const { opencode, configDirectory, startAgentServer } = createOpencodeHome(BUNDLED_OPENCODE);
      fs.mkdirSync(configDirectory, { recursive: true });
      writeConfig(configDirectory, { type: 'remote', url: await startMcpServerWithSignIn() });
      const agent = await startAgentServer();
      await waitForPlugins(agent);
      await agent.integration.connect.key({ integrationID: 'groq', key: 'gsk-test' });
      const mcpAccountId = await signInToMcpServer(agent, 'acme');

      const signedIn = await listSignedIn(opencode);

      assert.deepEqual({ signedIn, isMcpAccount: mcpAccountId.startsWith('mcp_') }, { signedIn: ['groq'], isMcpAccount: true });
    },
    OPTIONS,
  );
});

// Signs in to an MCP server as `opencode mcp auth` does, and gives the id of its account once OpenCode has it.
async function signInToMcpServer(agent: AgentServer, name: string): Promise<string> {
  const findAccount = async () => (await agent.integration.list()).data.find((integration) => integration.name === name);
  let account = await findAccount();
  while (!account) {
    await setTimeout(SIGN_IN_POLL_MS);
    account = await findAccount();
  }
  const { data: attempt } = await agent.integration.oauth.connect({ integrationID: account.id, methodID: account.id });
  await fetch(attempt.url);
  while ((await findAccount())?.connections.length !== 1) await setTimeout(SIGN_IN_POLL_MS);
  return account.id;
}
