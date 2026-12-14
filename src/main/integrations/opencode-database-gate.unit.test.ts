import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createOpencodeDatabaseGate } from './opencode-database-gate.ts';

describe('createOpencodeDatabaseGate', () => {
  it('holds the other servers until the first one has set up the database', async () => {
    const gate = createOpencodeDatabaseGate();
    const firstStart = Promise.withResolvers<void>();
    const startedServers: string[] = [];
    const first = gate.startServer(() => {
      startedServers.push('first');
      return firstStart.promise;
    });
    const second = gate.startServer(async () => {
      startedServers.push('second');
    });
    await setImmediate();
    const startedBeforeSetUp = [...startedServers];

    firstStart.resolve();
    await Promise.all([first, second]);

    assert.deepEqual({ startedBeforeSetUp, startedServers }, { startedBeforeSetUp: ['first'], startedServers: ['first', 'second'] });
  });

  it('starts the servers at once after the database is set up', async () => {
    const gate = createOpencodeDatabaseGate();
    await gate.startServer(async () => {});
    const startedServers: string[] = [];

    void gate.startServer(async () => {
      startedServers.push('second');
    });
    void gate.startServer(async () => {
      startedServers.push('third');
    });

    assert.deepEqual(startedServers, ['second', 'third']);
  });

  it('lets the waiting launches go ahead when the first server fails to start', async () => {
    const gate = createOpencodeDatabaseGate();
    const setUps: string[] = [];
    const first = gate.startServer(() => Promise.reject(new Error('OpenCode stopped its server with the exit code 1.')));
    const second = gate.startServer(async () => 'second');
    const launch = gate.waitForSetUp(async () => setUps.push('set up'));

    const results = await Promise.allSettled([first, second, launch]);

    assert.deepEqual(
      { results: results.map((result) => result.status), setUps },
      { results: ['rejected', 'fulfilled', 'fulfilled'], setUps: [] },
    );
  });

  it('sets up the database for a launch that comes while no server starts, and only once', async () => {
    const gate = createOpencodeDatabaseGate();
    const setUps: string[] = [];
    const setUp = () => gate.startServer(async () => setUps.push('set up'));

    await gate.waitForSetUp(setUp);
    await gate.waitForSetUp(setUp);

    assert.deepEqual(setUps, ['set up']);
  });

  it('lets a launch go ahead when the server that it started to set up the database fails', async () => {
    const gate = createOpencodeDatabaseGate();

    const launch = gate.waitForSetUp(() => gate.startServer(() => Promise.reject(new Error('spawn opencode ENOENT'))));

    await assert.doesNotReject(launch);
  });
});
