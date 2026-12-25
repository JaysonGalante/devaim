import assert from 'node:assert/strict';
import path from 'node:path';
import { describe } from 'node:test';
import type { OpencodeGateway } from '#main/agents/application/ports.ts';
import { listCredentialIds } from '#main/agents/domain/model-providers.ts';
import { itParam } from '#test-support/it-param.ts';
import { OPENCODE_PROGRAMS, createOpencodeHome } from '#test-support/opencode-home.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { waitForPlugins } from './opencode-server.ts';

const OPTIONS = { timeout: 30_000 };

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
});
