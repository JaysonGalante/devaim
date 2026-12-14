import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { isProcessAlive } from '#e2e-support/process-tree.ts';
import { STOP_GRACE_MS } from '#main/shared/infrastructure/process-groups.ts';
import { UserFacingError } from '#shared/errors.ts';
import { writeFakeProgram } from '#test-support/fake-binaries.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { QuitInProgressError } from '../application/quit-in-progress-error.ts';
import type { TaskProcessRunner } from '../application/scheduled-tasks.ts';
import { createTaskProcessRunner } from './task-process-runner.ts';

type RunEnd = Parameters<Parameters<TaskProcessRunner['start']>[1]>[0];

const TASK_ID = 'monday-release';
const SIGNAL_PROOF_PROGRAM = `trap '' TERM HUP; sleep 60 & echo "started $$ $!"; wait`;
const STARTED_PROCESS_IDS = /started (\d+) (\d+)\n/;
const PROCESS_LIST_DELAY_SECONDS = 0.5;
const END_TIMEOUT_MS = 3_000;
const POLL_MS = 50;
const TEST_TIMEOUT_MS = 10_000;

describe('createTaskProcessRunner', () => {
  it('starts no run once closed, so that none outlives the quit of devaim', async () => {
    const runner = createRunner(writeFakeProgram('exit 0'));
    await runner.close();

    const act = () => startRun(runner);

    assert.throws(act, QuitInProgressError);
  });

  it('refuses to start a task that is already running, so that no run escapes the stop', { timeout: TEST_TIMEOUT_MS }, async () => {
    const runner = createRunner(writeFakeProgram('echo "started"; exec sleep 60'));
    await waitForLog(startRun(runner).logPath, /started\n/);

    const act = () => startRun(runner);

    assert.throws(act, new UserFacingError('errors.scheduling.alreadyRunning'));
  });

  it(
    'ends a run and every process it started, soon after the grace, when they ignore SIGTERM and SIGHUP',
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const runner = createRunner(writeFakeProgram(SIGNAL_PROOF_PROGRAM));
      const processIds = await waitForStartedProcessIds(startRun(runner).logPath);
      after(() => killSurvivors(processIds));

      runner.stop(TASK_ID, 'quit');
      const survivingProcessIds = await waitForProcessesToEnd(processIds);

      assert.deepEqual(survivingProcessIds, []);
    },
  );

  it('reports why devaim stopped a run, so that it does not count as failed', { timeout: TEST_TIMEOUT_MS }, async () => {
    const runner = createRunner(writeFakeProgram('exec sleep 60'));
    const { ending } = startRun(runner);

    await runner.stop(TASK_ID, 'quit');

    assert.equal((await ending).stopCause, 'quit');
  });

  it('keeps the outcome of a run that ends on its own while devaim lists its processes', { timeout: TEST_TIMEOUT_MS }, async () => {
    useSlowProcessList();
    const runner = createRunner(writeFakeProgram('exit 3'));
    const { ending } = startRun(runner);

    await runner.stop(TASK_ID, 'quit');

    const { exitCode, stopCause } = await ending;
    assert.deepEqual({ exitCode, stopCause }, { exitCode: 3, stopCause: null });
  });

  it('ends the log of a stopped run with why devaim stopped it', { timeout: TEST_TIMEOUT_MS }, async () => {
    const runner = createRunner(writeFakeProgram('echo "started"; exec sleep 60'));
    const { logPath } = startRun(runner);
    await waitForLog(logPath, /started\n/);

    await runner.stop(TASK_ID, 'quit');

    assert.equal(fs.readFileSync(logPath, 'utf8'), 'started\n\nscheduling.log.stoppedByQuit\n');
  });

  it('closes as soon as every run has ended on SIGTERM, before the grace', { timeout: TEST_TIMEOUT_MS }, async () => {
    const runner = createRunner(writeFakeProgram('exec sleep 60'));
    startRun(runner);

    const closingStartedAt = performance.now();
    await runner.close();
    const closingMs = performance.now() - closingStartedAt;

    assert.deepEqual(
      { isRunning: runner.isRunning(TASK_ID), isBeforeTheGrace: closingMs < STOP_GRACE_MS },
      { isRunning: false, isBeforeTheGrace: true },
    );
  });
});

function createRunner(binaryPath: string) {
  const logDirectory = createTemporaryDirectory();
  const runner = createTaskProcessRunner({
    binaryPath,
    logDirectory: () => logDirectory,
    environment: () => ({}),
    translateText: ({ key }) => key,
  });
  after(() => runner.close());
  return runner;
}

function startRun(runner: TaskProcessRunner) {
  const logPath = runner.buildLogPath(TASK_ID, new Date().toISOString());
  const ending = Promise.withResolvers<RunEnd>();
  runner.start({ taskId: TASK_ID, args: [], cwd: os.tmpdir(), configContent: '{}', logPath, notice: null }, ending.resolve);
  return { logPath, ending: ending.promise };
}

function useSlowProcessList() {
  const inheritedPath = process.env.PATH;
  const psPath = writeFakeProgram(`sleep ${PROCESS_LIST_DELAY_SECONDS}; exec /bin/ps "$@"`, { name: 'ps' });
  process.env.PATH = `${path.dirname(psPath)}${path.delimiter}${inheritedPath ?? ''}`;
  after(() => (process.env.PATH = inheritedPath));
}

async function waitForStartedProcessIds(logPath: string) {
  const [, ...processIds] = await waitForLog(logPath, STARTED_PROCESS_IDS);
  return processIds.map(Number);
}

async function waitForLog(logPath: string, pattern: RegExp) {
  const deadline = performance.now() + END_TIMEOUT_MS;
  while (performance.now() < deadline) {
    const match = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8').match(pattern) : null;
    if (match) return match;
    await setTimeout(POLL_MS);
  }
  throw new Error(`The log ${logPath} never matched ${pattern}.`);
}

async function waitForProcessesToEnd(processIds: number[]) {
  const deadline = performance.now() + END_TIMEOUT_MS;
  while (processIds.some(isProcessAlive) && performance.now() < deadline) await setTimeout(POLL_MS);
  return processIds.filter(isProcessAlive);
}

function killSurvivors(processIds: number[]) {
  for (const processId of processIds.filter(isProcessAlive)) process.kill(processId, 'SIGKILL');
}
