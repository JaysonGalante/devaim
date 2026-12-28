import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { type TestContext, after, describe, it } from 'node:test';
import { FAKE_OPENCODE, writeFakeProgram } from '#test-support/fake-binaries.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createTestOpencode } from '#test-support/test-opencode.ts';
import { createOpencodeDatabaseGate } from './opencode-database-gate.ts';
import {
  OpencodeTimeoutError,
  fetchSettledModelList,
  startOpencodeServerSession,
  waitForPlugins,
  findTimeLimit,
} from './opencode-server.ts';

describe('startOpencodeServerSession', () => {
  it('ends the server on close, which waits until its process has ended', async () => {
    const session = await startTestServer({ XDG_CONFIG_HOME: createTemporaryDirectory() });
    let hasExited = false;
    void session.exited.then(() => (hasExited = true));
    const configWhileOpen = await session.api.config.get();
    const hasExitedBeforeClose = hasExited;

    await session.close();

    assert.deepEqual(
      { configWhileOpen, hasExitedBeforeClose, hasExited },
      { configWhileOpen: [], hasExitedBeforeClose: false, hasExited: true },
    );
    await assert.rejects(() => session.api.config.get(), { message: 'fetch failed' });
  });

  it('tells that the server ended on its own', async () => {
    const session = await startTestServer({ DEVAIM_FAKE_OPENCODE_CRASHING_ROUTE: 'GET /api/config' });

    const [reading] = await Promise.allSettled([session.api.config.get(), session.exited]);

    assert.equal(reading.status, 'rejected');
  });

  itParam(
    'says why a server ended during its start, even when ${value.title}',
    [
      { title: 'the reason comes after its end', script: `(sleep 0.1; echo 'The database is locked.' >&2) &\nexit 1` },
      { title: 'it leaves a process behind', script: `sleep 3 &\necho 'The database is locked.' >&2\nexit 1` },
    ],
    async ({ script }) => {
      const act = () => startTestServer({}, { binaryPath: writeFakeProgram(script) });

      await assert.rejects(act, { message: 'The database is locked.' });
    },
    { timeout: 2_000 },
  );

  it('starts no other server until a first one has set up a new OpenCode database', async () => {
    const env = { XDG_CONFIG_HOME: createTemporaryDirectory(), DEVAIM_FAKE_OPENCODE_DATA: createTemporaryDirectory() };
    const databaseGate = createOpencodeDatabaseGate();

    const sessions = await Promise.all([startTestServer(env, { databaseGate }), startTestServer(env, { databaseGate })]);

    assert.deepEqual(await Promise.all(sessions.map(({ api }) => api.config.get())), [[], []]);
  });

  itParam(
    'stops waiting for ${value.title}',
    [
      { title: 'an answer that OpenCode never sends', variable: 'DEVAIM_FAKE_OPENCODE_STALLED_ROUTE' },
      { title: 'the rest of an answer that OpenCode started', variable: 'DEVAIM_FAKE_OPENCODE_STALLED_BODY_ROUTE' },
    ],
    async ({ variable }) => {
      const { api } = await startTestServer({ [variable]: 'GET /api/config' });

      const act = () => api.config.get();

      await assert.rejects(act, new OpencodeTimeoutError('OpenCode did not answer /api/config within 10 seconds.'));
    },
    { timeout: 20_000 },
  );

  itParam(
    'fails with the status and ${value.title}, which the client of OpenCode does not tell',
    [
      {
        title: 'the sentence of the error that OpenCode answered',
        body: JSON.stringify({ _tag: 'UnknownError', message: 'The database is locked.' }),
        told: 'The database is locked.',
      },
      {
        title: 'the sentence of an error on something else than a session',
        body: JSON.stringify({ _tag: 'LocationNotFoundError', message: 'The folder is gone.' }),
        told: 'The folder is gone.',
      },
      { title: 'the whole error when it has no sentence', body: '{"_tag":"UnknownError"}', told: '{"_tag":"UnknownError"}' },
      { title: 'the whole answer when it is not JSON', body: 'Bad gateway', told: 'Bad gateway' },
    ],
    async ({ body, told }) => {
      const url = await startFailingServer(body);
      const { api } = await startTestServer({}, { binaryPath: writeFakeProgram(`echo '{"url":"${url}"}'\nexec cat`) });

      const act = () => api.config.get();

      await assert.rejects(act, { message: `OpenCode answered 500 for /api/config: ${told}` });
    },
  );
});

describe('fetchSettledModelList', () => {
  it('gives the last error of OpenCode when the model list does not come in time', async (context) => {
    context.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const api = {
      plugin: { list: () => Promise.reject(new Error('OpenCode answered 500 for /api/plugin: the plugins did not load')) },
      model: { list: () => Promise.reject(new Error('the plugins load the models')) },
    };

    const listing = fetchSettledModelList(api);
    listing.catch(() => {});
    await advanceMockedTime(context, 15_000);

    await assert.rejects(
      listing,
      new OpencodeTimeoutError(
        'OpenCode did not list its models in time. Last error: OpenCode answered 500 for /api/plugin: the plugins did not load',
      ),
    );
  });
});

describe('waitForPlugins', () => {
  it('stops waiting for plugins that never load', async (context) => {
    context.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const api = { plugin: { list: async () => ({ location: { directory: '/home/demo' }, data: [] }) } } as unknown as Parameters<
      typeof waitForPlugins
    >[0];

    const waiting = waitForPlugins(api);
    waiting.catch(() => {});
    await advanceMockedTime(context, 30_000);

    await assert.rejects(waiting, new OpencodeTimeoutError('OpenCode did not load its plugins in time.'));
  });
});

async function startTestServer(
  env: Record<string, string>,
  { binaryPath = FAKE_OPENCODE, databaseGate = createOpencodeDatabaseGate() } = {},
) {
  const session = await startOpencodeServerSession({ binaryPath, cwd: createTemporaryDirectory(), env, databaseGate });
  after(() => session.close());
  return session;
}

// A server that answers each request with the status 500 and the same body.
async function startFailingServer(body: string): Promise<string> {
  const server = http.createServer((_request, response) => response.writeHead(500).end(body));
  after(() => server.close());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function advanceMockedTime(context: TestContext, durationMs: number): Promise<void> {
  for (let elapsedMs = 0; elapsedMs <= durationMs; elapsedMs += 100) {
    await new Promise((resolve) => setImmediate(resolve));
    context.mock.timers.tick(100);
  }
}

describe('createOpencodeCli integration auth', () => {
  it('lists methods, connects by API key, and runs an OAuth session to completion', async () => {
    const dir = createTemporaryDirectory();
    const accountsPath = path.join(dir, 'accounts.json');
    const opencode = createTestOpencode({
      homedir: dir,
      environment: () => ({
        DEVAIM_FAKE_OPENCODE_ACCOUNTS: accountsPath,
        DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: '50',
      }),
    });

    const openaiMethods = await opencode.fetchIntegrationMethods('openai');
    assert.deepEqual(
      openaiMethods.map((method) => [method.id, method.type]),
      [
        ['chatgpt-token-sharing', 'oauth'],
        ['key', 'key'],
      ],
    );

    await opencode.connectProviderWithKey('openai', 'sk-demo-key');
    const afterKey = await opencode.listProviderAccounts();
    assert.equal(afterKey.find((account) => account.id === 'openai')?.connections[0]?.type, 'credential');

    const oauth = await opencode.startProviderOAuth('github-copilot', 'device', { deploymentType: 'github.com' });
    try {
      assert.match(oauth.attempt.instructions, /DEMO-1234/);
      let status = await oauth.poll();
      for (let tries = 0; tries < 20 && status.status === 'pending'; tries += 1) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        status = await oauth.poll();
      }
      assert.equal(status.status, 'complete');
    } finally {
      oauth.close();
    }

    const afterOAuth = await opencode.listProviderAccounts();
    assert.equal(afterOAuth.find((account) => account.id === 'github-copilot')?.connections[0]?.type, 'credential');
  });
});

describe('findTimeLimit', () => {
  itParam(
    'gives ${value.limit} ms to ${value.apiPath}',
    [
      { apiPath: '/api/session/ses_1/prompt', limit: 10_000 },
      { apiPath: '/api/command', limit: 10_000 },
      // It can run the tests of the repository first.
      { apiPath: '/api/session/ses_1/command', limit: 300_000 },
    ],
    ({ apiPath, limit }) => {
      const found = findTimeLimit(apiPath);

      assert.equal(found, limit);
    },
  );
});
