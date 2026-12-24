import assert from 'node:assert/strict';
import { type TestContext, describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { itParam } from '#test-support/it-param.ts';
import { createOpencodeHelperServer } from './opencode-helper-server.ts';
import type { OpencodeServerApi } from './opencode-server.ts';

const DENY_MCP = { action: 'mcp.use', resource: '*', effect: 'deny' };
const OLLAMA_CONFIG = JSON.stringify({ providers: { ollama: {} } });

interface StartedServer {
  environment: Record<string, string>;
  state: 'running' | 'ended';
  end(): void;
}

// A helper whose servers are only recorded. Each call sees which server it runs on, counted from 1.
function setUpHelper({ startErrors = [] as Error[], hasServersThatNeverEnd = false } = {}) {
  const servers: StartedServer[] = [];
  const variables: Record<string, string> = { OPENAI_API_KEY: 'first' };
  const helper = createOpencodeHelperServer({
    environment: () => ({ ...variables }),
    async start(environment) {
      const { promise: exited, resolve } = Promise.withResolvers<void>();
      const server: StartedServer = {
        environment,
        state: 'running',
        end() {
          server.state = 'ended';
          resolve();
        },
      };
      servers.push(server);
      const api = { serverNumber: servers.length } as unknown as OpencodeServerApi;
      const startError = startErrors.shift();
      if (startError) throw startError;
      return {
        api,
        exited,
        close() {
          if (!hasServersThatNeverEnd) server.end();
          return exited;
        },
      };
    },
  });
  return { helper, variables, servers, listStates: () => servers.map(({ state }) => state) };
}

const readServerNumber = async (api: OpencodeServerApi) => (api as unknown as { serverNumber: number }).serverNumber;

// A call that lasts until the test ends it.
function createLongCall() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return {
    end: resolve,
    async run(api: OpencodeServerApi) {
      await promise;
      return readServerNumber(api);
    },
  };
}

describe('createOpencodeHelperServer', () => {
  it('runs every call on one server, at the same time or one after the other, and starts none before the first', async () => {
    const { helper, listStates } = setUpHelper();
    const statesBefore = listStates();

    const together = await Promise.all([helper.use(readServerNumber), helper.use(readServerNumber)]);
    const later = await helper.use(readServerNumber);

    assert.deepEqual(
      { statesBefore, together, later, states: listStates() },
      { statesBefore: [], together: [1, 1], later: 1, states: ['running'] },
    );
  });

  it('gives the server the environment of devaim and the config of the call, without any MCP server', async () => {
    const { helper, servers } = setUpHelper();

    await helper.use(readServerNumber, OLLAMA_CONFIG);

    assert.deepEqual(
      servers.map(({ environment: { OPENCODE_CONFIG_CONTENT, ...environment } }) => ({
        environment,
        config: JSON.parse(OPENCODE_CONFIG_CONTENT ?? '') as unknown,
      })),
      [{ environment: { OPENAI_API_KEY: 'first' }, config: { providers: { ollama: {} }, policies: [DENY_MCP] } }],
    );
  });

  it('keeps the server for a call that gives no config, and gives the last config to the server that replaces it', async () => {
    const { helper, servers } = setUpHelper();
    await helper.use(readServerNumber, OLLAMA_CONFIG);
    const sameServer = await helper.use(readServerNumber);
    helper.replace();

    await helper.use(readServerNumber);

    const [first, second] = servers.map(({ environment }) => environment.OPENCODE_CONFIG_CONTENT);
    assert.deepEqual({ sameServer, second }, { sameServer: 1, second: first });
  });

  itParam(
    'replaces the server when ${value.title}',
    [
      { title: 'the environment of devaim changes', key: 'second', configContent: '{}' },
      { title: 'a call gives another config', key: 'first', configContent: OLLAMA_CONFIG },
    ],
    async ({ key, configContent }) => {
      const { helper, variables, listStates } = setUpHelper();
      await helper.use(readServerNumber, '{}');
      variables.OPENAI_API_KEY = key;

      const serverNumber = await helper.use(readServerNumber, configContent);

      assert.deepEqual({ serverNumber, states: listStates() }, { serverNumber: 2, states: ['ended', 'running'] });
    },
  );

  it('keeps a replaced server until its last call ends, while the new calls go to the new one', async () => {
    const { helper, listStates } = setUpHelper();
    const [firstCall, secondCall] = [createLongCall(), createLongCall()];
    const calls = [helper.use(firstCall.run), helper.use(secondCall.run)];
    await setImmediate();
    helper.replace();
    const newCall = await helper.use(readServerNumber);
    firstCall.end();
    await calls[0];
    const statesDuringSecondCall = listStates();

    secondCall.end();

    assert.deepEqual(
      { newCall, oldCalls: await Promise.all(calls), statesDuringSecondCall, states: listStates() },
      { newCall: 2, oldCalls: [1, 1], statesDuringSecondCall: ['running', 'running'], states: ['ended', 'running'] },
    );
  });

  it('keeps a replaced server for a sign-in until its release, counted once', async () => {
    const { helper, listStates } = setUpHelper();
    const [firstLease, secondLease] = [await helper.lease(), await helper.lease()];
    helper.replace();
    firstLease.release();
    firstLease.release();
    await setImmediate();
    const statesAfterFirstRelease = listStates();

    secondLease.release();
    await setImmediate();

    assert.deepEqual(
      { server: await readServerNumber(secondLease.api), statesAfterFirstRelease, states: listStates() },
      { server: 1, statesAfterFirstRelease: ['running'], states: ['ended'] },
    );
  });

  it('starts nothing when it replaces a server that never started', () => {
    const { helper, listStates } = setUpHelper();

    helper.replace();

    assert.deepEqual(listStates(), []);
  });

  it('frees the server after a call that failed', async () => {
    const { helper, listStates } = setUpHelper();
    const act = () => helper.use(() => Promise.reject(new Error('OpenCode answered 500')));

    await assert.rejects(act, { message: 'OpenCode answered 500' });
    helper.replace();
    await setImmediate();

    assert.deepEqual(listStates(), ['ended']);
  });

  it('fails every call that waits for a server that cannot start, then starts another one', async () => {
    const { helper, servers } = setUpHelper({ startErrors: [new Error('spawn opencode ENOENT')] });
    const waiting = await Promise.allSettled([helper.use(readServerNumber), helper.lease()]);

    const next = await helper.use(readServerNumber);

    assert.deepEqual(
      { waiting: waiting.map((call) => call.status === 'rejected' && String(call.reason)), next, startCount: servers.length },
      { waiting: ['Error: spawn opencode ENOENT', 'Error: spawn opencode ENOENT'], next: 2, startCount: 2 },
    );
  });

  it('starts another server after one that ended on its own', async () => {
    const { helper, servers, listStates } = setUpHelper();
    await helper.use(readServerNumber);
    servers[0]?.end();
    await setImmediate();

    const serverNumber = await helper.use(readServerNumber);

    assert.deepEqual({ serverNumber, states: listStates() }, { serverNumber: 2, states: ['ended', 'running'] });
  });

  it('ends every server on close, even during their calls, and refuses the next calls', async () => {
    const { helper, listStates } = setUpHelper();
    await helper.lease();
    helper.replace();
    await helper.lease();

    await helper.close();

    assert.deepEqual(listStates(), ['ended', 'ended']);
    await assert.rejects(() => helper.use(readServerNumber), { message: 'devaim has closed the helper server of OpenCode.' });
    await assert.rejects(() => helper.lease(), { message: 'devaim has closed the helper server of OpenCode.' });
    assert.equal(listStates().length, 2);
  });

  it('does not hold the quit of devaim for a server that never ends', async (context: TestContext) => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const { helper } = setUpHelper({ hasServersThatNeverEnd: true });
    await helper.use(readServerNumber);
    let hasClosed = false;
    const closing = helper.close().then(() => (hasClosed = true));
    context.mock.timers.tick(3_999);
    await setImmediate();
    const hasClosedEarly = hasClosed;

    context.mock.timers.tick(1);
    await closing;

    assert.deepEqual({ hasClosedEarly, hasClosed }, { hasClosedEarly: false, hasClosed: true });
  });
});
