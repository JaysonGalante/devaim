import assert from 'node:assert/strict';
import path from 'node:path';
import { type TestContext, describe, it } from 'node:test';
import { FAKE_BIN_DIRECTORY } from '#test-support/fake-binaries.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createOpencodeCli } from './opencode-cli.ts';
import { createOpencodeDatabaseGate } from './opencode-database-gate.ts';
import {
  OpencodeTimeoutError,
  fetchSettledModelList,
  startOpencodeServerSession,
  waitForPlugins,
  withOpencodeServer,
} from './opencode-server.ts';

describe('startOpencodeServerSession', () => {
  it('ends the server on close, which waits until its process has ended', async () => {
    const session = await startOpencodeServerSession({
      binaryPath: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
      cwd: createTemporaryDirectory(),
      env: { XDG_CONFIG_HOME: createTemporaryDirectory() },
      databaseGate: createOpencodeDatabaseGate(),
    });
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
    const session = await startOpencodeServerSession({
      binaryPath: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
      cwd: createTemporaryDirectory(),
      env: { DEVAIM_FAKE_OPENCODE_CRASHING_ROUTE: 'GET /api/config' },
      databaseGate: createOpencodeDatabaseGate(),
    });

    const [reading] = await Promise.allSettled([session.api.config.get(), session.exited]);

    assert.equal(reading.status, 'rejected');
  });
});

describe('withOpencodeServer', () => {
  it('stops waiting for an answer that OpenCode never sends', { timeout: 20_000 }, async () => {
    const server = {
      binaryPath: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
      cwd: createTemporaryDirectory(),
      env: { DEVAIM_FAKE_OPENCODE_STALLED_ROUTE: 'GET /api/config' },
      databaseGate: createOpencodeDatabaseGate(),
    };

    const act = () => withOpencodeServer(server, (api) => api.config.get());

    await assert.rejects(act, new OpencodeTimeoutError('OpenCode did not answer /api/config within 10 seconds.'));
  });

  it('starts no other server until a first one has set up a new OpenCode database', async () => {
    const server = {
      binaryPath: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
      cwd: createTemporaryDirectory(),
      env: { XDG_CONFIG_HOME: createTemporaryDirectory(), DEVAIM_FAKE_OPENCODE_DATA: createTemporaryDirectory() },
      databaseGate: createOpencodeDatabaseGate(),
    };
    const readConfig = () => withOpencodeServer(server, (api) => api.config.get());

    const configs = await Promise.all([readConfig(), readConfig()]);

    assert.deepEqual(configs, [[], []]);
  });

  it('stops waiting for the rest of an answer that OpenCode started', { timeout: 20_000 }, async () => {
    const server = {
      binaryPath: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
      cwd: createTemporaryDirectory(),
      env: { DEVAIM_FAKE_OPENCODE_STALLED_BODY_ROUTE: 'GET /api/config' },
      databaseGate: createOpencodeDatabaseGate(),
    };

    const act = () => withOpencodeServer(server, (api) => api.config.get());

    await assert.rejects(act, new OpencodeTimeoutError('OpenCode did not answer /api/config within 10 seconds.'));
  });

  it('fails with the status and the body that OpenCode answered, which the client of OpenCode does not tell', async () => {
    const server = {
      binaryPath: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
      cwd: createTemporaryDirectory(),
      env: { DEVAIM_FAKE_OPENCODE_FAILING_ROUTE: 'GET /api/config' },
      databaseGate: createOpencodeDatabaseGate(),
    };

    const act = () => withOpencodeServer(server, (api) => api.config.get());

    await assert.rejects(act, {
      message: 'OpenCode answered 500 for /api/config: {"_tag":"UnknownError","message":"The fake OpenCode failed on purpose."}',
    });
  });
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
    const opencode = createOpencodeCli({
      binaryPath: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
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
