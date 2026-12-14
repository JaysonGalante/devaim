import assert from 'node:assert/strict';
import path from 'node:path';
import { type TestContext, describe, it } from 'node:test';
import { FAKE_BIN_DIRECTORY } from '#test-support/fake-binaries.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createOpencodeDatabaseGate } from './opencode-database-gate.ts';
import { fetchSettledModelList, withOpencodeServer } from './opencode-server.ts';

describe('withOpencodeServer', () => {
  it('stops waiting for an answer that OpenCode never sends', { timeout: 20_000 }, async () => {
    const server = {
      binaryPath: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
      cwd: createTemporaryDirectory(),
      env: { DEVAIM_FAKE_OPENCODE_STALLED_ROUTE: 'GET /api/config' },
      databaseGate: createOpencodeDatabaseGate(),
    };

    const act = () => withOpencodeServer(server, (api) => api.get('/api/config'));

    await assert.rejects(act, { message: 'OpenCode did not answer /api/config within 10 seconds.' });
  });

  it('starts no other server until a first one has set up a new OpenCode database', async () => {
    const server = {
      binaryPath: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
      cwd: createTemporaryDirectory(),
      env: { XDG_CONFIG_HOME: createTemporaryDirectory(), DEVAIM_FAKE_OPENCODE_DATA: createTemporaryDirectory() },
      databaseGate: createOpencodeDatabaseGate(),
    };
    const readConfig = () => withOpencodeServer(server, (api) => api.get('/api/config'));

    const configs = await Promise.all([readConfig(), readConfig()]);

    assert.deepEqual(configs, ['[]', '[]']);
  });
});

describe('fetchSettledModelList', () => {
  it('gives the last error of OpenCode when the model list does not come in time', async (context) => {
    context.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const api = {
      get: () => Promise.reject(new Error('OpenCode answered 500 for /api/plugin: the plugins did not load')),
      post: () => Promise.resolve(''),
    };

    const listing = fetchSettledModelList(api);
    listing.catch(() => {});
    await advanceMockedTime(context, 15_000);

    await assert.rejects(listing, {
      message: 'OpenCode did not list its models in time. Last error: OpenCode answered 500 for /api/plugin: the plugins did not load',
    });
  });
});

async function advanceMockedTime(context: TestContext, durationMs: number): Promise<void> {
  for (let elapsedMs = 0; elapsedMs <= durationMs; elapsedMs += 100) {
    await new Promise((resolve) => setImmediate(resolve));
    context.mock.timers.tick(100);
  }
}
