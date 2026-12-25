import assert from 'node:assert/strict';
import { type TestContext, after, describe, it, mock } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { buildHelperConfigContent } from '#main/agents/domain/helper-config.ts';
import { itParam } from '#test-support/it-param.ts';
import { createOpencodeHelperServer } from './opencode-helper-server.ts';
import { type OpencodeServerApi, OpencodeTimeoutError } from './opencode-server.ts';

const FIVE_SECONDS_MS = 5_000;
const TEN_MINUTES_MS = 10 * 60_000;
const OLLAMA_CONFIG = JSON.stringify({ providers: { ollama: {} } });

interface StartedServer {
  environment: Record<string, string>;
  state: 'running' | 'ended';
  end(): void;
}

// A helper whose servers are only recorded. Each call sees which server it runs on, counted from 1.
function setUpHelper({
  startErrors = [] as Error[],
  ready = Promise.resolve(),
  hasServersThatNeverEnd = false,
  fetchInitialConfigContent = async () => '{}',
} = {}) {
  const servers: StartedServer[] = [];
  const variables: Record<string, string> = { OPENAI_API_KEY: 'first' };
  const helper = createOpencodeHelperServer({
    environment: () => ({ ...variables }),
    fetchInitialConfigContent,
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
      await ready;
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
      servers.map(({ environment }) => environment),
      [{ OPENAI_API_KEY: 'first', OPENCODE_CONFIG_CONTENT: buildHelperConfigContent(OLLAMA_CONFIG) }],
    );
  });

  it('starts with the initial config for a first call that gives none, then keeps the server for a call that gives the same', async () => {
    let askCount = 0;
    const { helper, servers } = setUpHelper({ fetchInitialConfigContent: async () => ((askCount += 1), OLLAMA_CONFIG) });
    await helper.use(readServerNumber);
    await helper.use(readServerNumber);

    const serverNumber = await helper.use(readServerNumber, OLLAMA_CONFIG);

    const configContents = servers.map(({ environment }) => environment.OPENCODE_CONFIG_CONTENT);
    assert.deepEqual(
      { serverNumber, configContents, askCount },
      { serverNumber: 1, configContents: [buildHelperConfigContent(OLLAMA_CONFIG)], askCount: 1 },
    );
  });

  it('runs a first call that waits for the initial config on the server of a call that gave its own meanwhile', async () => {
    const initialConfig = Promise.withResolvers<string>();
    const { helper, listStates } = setUpHelper({ fetchInitialConfigContent: () => initialConfig.promise });
    const firstCall = helper.use(readServerNumber);
    const callWithConfig = await helper.use(readServerNumber, OLLAMA_CONFIG);
    initialConfig.resolve('{}');

    const serverNumber = await firstCall;

    assert.deepEqual({ serverNumber, callWithConfig, states: listStates() }, { serverNumber: 1, callWithConfig: 1, states: ['running'] });
  });

  it('starts without a config for a first call when devaim cannot build the initial one', async () => {
    const { helper, servers } = setUpHelper({ fetchInitialConfigContent: () => Promise.reject(new Error('Ollama answered 500')) });

    await helper.use(readServerNumber);

    assert.deepEqual(
      servers.map(({ environment }) => environment.OPENCODE_CONFIG_CONTENT),
      [buildHelperConfigContent('{}')],
    );
  });

  it('keeps the server for a call that gives no config, and gives the last config to the server that replaces it', async () => {
    const { helper, servers } = setUpHelper();
    await helper.use(readServerNumber, OLLAMA_CONFIG);
    const sameServer = await helper.use(readServerNumber);
    helper.replace('test');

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
    helper.replace('test');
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
    helper.replace('test');
    const server = await secondLease.run(readServerNumber);
    firstLease.release();
    firstLease.release();
    await setImmediate();
    const statesAfterFirstRelease = listStates();

    secondLease.release();
    await setImmediate();

    assert.deepEqual(
      { server, statesAfterFirstRelease, states: listStates() },
      { server: 1, statesAfterFirstRelease: ['running'], states: ['ended'] },
    );
  });

  it('keeps a server replaced during its start for the call that waits for it', async () => {
    const start = Promise.withResolvers<void>();
    const { helper, listStates } = setUpHelper({ ready: start.promise });
    const readStatesDuringCall = helper.use(async () => {
      await setImmediate();
      return listStates();
    });
    helper.replace('test');

    start.resolve();

    assert.deepEqual(await readStatesDuringCall, ['running']);
  });

  it('starts nothing when it replaces or refreshes a server that never started', () => {
    const { helper, listStates } = setUpHelper();

    helper.replace('test');
    helper.refresh();

    assert.deepEqual(listStates(), []);
  });

  itParam(
    'has a refresh ${value.title}',
    [
      { title: 'keep a server that started less than 5 seconds ago', ageMs: 4_999, states: ['running'] },
      { title: 'replace one that started before', ageMs: 5_000, states: ['ended', 'running'] },
    ],
    async ({ ageMs, states }) => {
      const { helper, listStates } = setUpHelper();
      mock.timers.enable({ apis: ['Date'] });
      after(() => mock.timers.reset());
      await helper.use(readServerNumber);
      mock.timers.tick(ageMs);

      helper.refresh();

      await helper.use(readServerNumber);
      assert.deepEqual(listStates(), states);
    },
  );

  it('frees the server after a call that failed', async () => {
    const { helper, listStates } = setUpHelper();
    await assert.rejects(() => helper.use(() => Promise.reject(new Error('OpenCode answered 500'))), { message: 'OpenCode answered 500' });

    helper.replace('test');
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

  it('replaces a server that did not answer in time, and keeps one that answered an error', async () => {
    const { helper, listStates } = setUpHelper();
    const callThatFails = (error: Error) => helper.use(() => Promise.reject(error));
    await assert.rejects(() => callThatFails(new Error('OpenCode answered 500')));
    const statesAfterError = listStates();

    await assert.rejects(() => callThatFails(new OpencodeTimeoutError('OpenCode did not answer')), { message: 'OpenCode did not answer' });
    const serverNumber = await helper.use(readServerNumber);

    assert.deepEqual(
      { statesAfterError, serverNumber, states: listStates() },
      { statesAfterError: ['running'], serverNumber: 2, states: ['ended', 'running'] },
    );
  });

  it('replaces a server that did not answer a step of a sign-in in time', async () => {
    const { helper } = setUpHelper();
    const signIn = await helper.lease();
    await assert.rejects(() => signIn.run(() => Promise.reject(new OpencodeTimeoutError('OpenCode did not answer'))));

    const serverNumber = await helper.use(readServerNumber);

    assert.equal(serverNumber, 2);
  });

  it('keeps the new server when a call on the old one gets no answer in time', async () => {
    const { helper, listStates } = setUpHelper();
    const lateCall = Promise.withResolvers<never>();
    const oldCall = helper.use(() => lateCall.promise);
    await setImmediate();
    helper.replace('test');
    await helper.use(readServerNumber);
    lateCall.reject(new OpencodeTimeoutError('OpenCode did not answer'));
    await assert.rejects(oldCall);

    const serverNumber = await helper.use(readServerNumber);

    assert.deepEqual({ serverNumber, states: listStates() }, { serverNumber: 2, states: ['ended', 'running'] });
  });

  it('ends the server after 10 minutes without a call, and starts another one at the next call', async (context: TestContext) => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const { helper, listStates } = setUpHelper();
    await helper.use(readServerNumber);
    context.mock.timers.tick(TEN_MINUTES_MS - 1);
    await helper.use(readServerNumber);
    context.mock.timers.tick(TEN_MINUTES_MS - 1);
    await setImmediate();
    const statesBefore = listStates();
    context.mock.timers.tick(1);
    await setImmediate();
    const statesAfter = listStates();

    const serverNumber = await helper.use(readServerNumber);

    assert.deepEqual({ statesBefore, statesAfter, serverNumber }, { statesBefore: ['running'], statesAfter: ['ended'], serverNumber: 2 });
  });

  it('keeps the server for a sign-in that lasts longer than 10 minutes', async (context: TestContext) => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const { helper, listStates } = setUpHelper();
    const signIn = await helper.lease();
    await helper.use(readServerNumber);
    context.mock.timers.tick(TEN_MINUTES_MS);
    await setImmediate();
    const statesDuringSignIn = listStates();

    signIn.release();
    context.mock.timers.tick(TEN_MINUTES_MS);
    await setImmediate();

    assert.deepEqual({ statesDuringSignIn, states: listStates() }, { statesDuringSignIn: ['running'], states: ['ended'] });
  });

  it('logs each start with its reason, and never a key or a config', async (context: TestContext) => {
    context.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const debug = context.mock.method(console, 'debug', () => {});
    const { helper, variables, servers } = setUpHelper();
    await helper.use(readServerNumber);
    variables.OPENAI_API_KEY = 'sk-secret';
    await helper.use(readServerNumber);
    context.mock.timers.tick(FIVE_SECONDS_MS);
    helper.refresh();
    await helper.use(readServerNumber);
    servers.at(-1)?.end();
    await setImmediate();
    await helper.use(readServerNumber);
    await assert.rejects(() => helper.use(() => Promise.reject(new OpencodeTimeoutError('OpenCode did not answer'))));
    await helper.use(readServerNumber);
    context.mock.timers.tick(TEN_MINUTES_MS);

    await helper.use(readServerNumber);

    const lines = debug.mock.calls.map(({ arguments: args }) => args.join(' ').replace(/\d+ ms/, 'N ms'));
    assert.deepEqual(lines, [
      'OpenCode helper server: started in N ms (first call)',
      'OpenCode helper server: started in N ms (new environment or config)',
      'OpenCode helper server: started in N ms (refresh of the models)',
      'OpenCode helper server: started in N ms (the last one ended)',
      'OpenCode helper server: started in N ms (no answer in time)',
      'OpenCode helper server: started in N ms (after an idle stop)',
    ]);
  });

  it('ends every server on close, even during their calls, and refuses the next calls', async () => {
    const { helper, listStates } = setUpHelper();
    await helper.lease();
    helper.replace('test');
    await helper.lease();

    await helper.close();

    assert.deepEqual(listStates(), ['ended', 'ended']);
    await assert.rejects(() => helper.use(readServerNumber), { message: 'devaim has closed the helper server of OpenCode.' });
    await assert.rejects(() => helper.lease(), { message: 'devaim has closed the helper server of OpenCode.' });
    assert.equal(listStates().length, 2);
  });

  it('ends its close when a server that starts meanwhile fails', async () => {
    const start = Promise.withResolvers<void>();
    const { helper } = setUpHelper({ ready: start.promise, startErrors: [new Error('spawn opencode ENOENT')] });
    const waitingCall = assert.rejects(() => helper.use(readServerNumber), { message: 'spawn opencode ENOENT' });
    await setImmediate();
    const closing = helper.close();

    start.resolve();

    await assert.doesNotReject(closing);
    await waitingCall;
  });

  it('does not hold the quit of devaim for a server that never ends, and starts none meanwhile', async (context: TestContext) => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const { helper, servers } = setUpHelper({ hasServersThatNeverEnd: true });
    await helper.use(readServerNumber);
    let hasClosed = false;
    const closing = helper.close().then(() => (hasClosed = true));
    await assert.rejects(() => helper.use(readServerNumber), { message: 'devaim has closed the helper server of OpenCode.' });
    context.mock.timers.tick(3_999);
    await setImmediate();
    const hasClosedEarly = hasClosed;

    context.mock.timers.tick(1);
    await closing;

    assert.deepEqual({ hasClosedEarly, hasClosed, startCount: servers.length }, { hasClosedEarly: false, hasClosed: true, startCount: 1 });
  });
});
