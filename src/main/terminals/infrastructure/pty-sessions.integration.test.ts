import assert from 'node:assert/strict';
import os from 'node:os';
import { after, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { isProcessAlive } from '#e2e-support/process-tree.ts';
import { STOP_GRACE_MS } from '#main/shared/infrastructure/process-groups.ts';
import { itParam } from '#test-support/it-param.ts';
import { createPtySessions } from './pty-sessions.ts';

const SHELL_SESSION_ID = 'project:shell';
const SHORT_LAUNCH = { command: 'true', args: [], cwd: os.tmpdir(), cols: 80, rows: 24 };
const SLEEP_LAUNCH = { command: 'sleep', args: ['60'], cwd: os.tmpdir(), cols: 80, rows: 24 };
const INTERACTIVE_SHELL_LAUNCH = { command: '/bin/sh', args: ['-i'], cwd: os.tmpdir(), cols: 80, rows: 24 };
const HANGUP_PROOF_TERMINALS = [
  { ignoringProcess: 'its shell', command: `trap '' HUP; sh -c 'printf "started %s %s\\n" $PPID $$; exec sleep 60'\r` },
  { ignoringProcess: 'only its program', command: `sh -c 'trap "" HUP; printf "started %s %s\\n" $PPID $$; exec sleep 60'\r` },
];
const STARTED_PROCESS_IDS = /started (\d+) (\d+)\r?\n/;
const IGNORED_EVENTS = { onData: () => {}, onExit: () => {} };
const END_TIMEOUT_MS = 3_000;
const END_POLL_MS = 50;
const TEST_TIMEOUT_MS = 10_000;

describe('createPtySessions', () => {
  it('starts no terminal once closed, so that none outlives the quit of devaim', () => {
    const terminals = createPtySessions();
    terminals.close();

    const act = () => terminals.start(SHELL_SESSION_ID, SHORT_LAUNCH, IGNORED_EVENTS);

    assert.throws(act, { message: 'devaim is quitting: the terminal project:shell does not start.' });
  });

  itParam(
    'ends a terminal and every process it started, soon after the grace, when ${value.ignoringProcess} ignores SIGHUP',
    HANGUP_PROOF_TERMINALS,
    async ({ command }) => {
      const terminals = createPtySessions();
      after(() => terminals.close());
      const processIds = await startHangupProofShell(terminals, command);
      after(() => killSurvivors(processIds));

      terminals.stop(SHELL_SESSION_ID);
      const survivingProcessIds = await waitForProcessesToEnd(processIds);

      assert.deepEqual(survivingProcessIds, []);
    },
    { timeout: TEST_TIMEOUT_MS },
  );

  it('closes as soon as every terminal has ended on SIGHUP, before the grace', { timeout: TEST_TIMEOUT_MS }, async () => {
    const terminals = createPtySessions();
    let hasExited = false;
    terminals.start(SHELL_SESSION_ID, SLEEP_LAUNCH, { onData: () => {}, onExit: () => (hasExited = true) });

    const closingStartedAt = performance.now();
    await terminals.close();
    const closingMs = performance.now() - closingStartedAt;

    assert.deepEqual({ hasExited, isBeforeTheGrace: closingMs < STOP_GRACE_MS }, { hasExited: true, isBeforeTheGrace: true });
  });
});

async function startHangupProofShell(terminals: ReturnType<typeof createPtySessions>, command: string) {
  const started = Promise.withResolvers<number[]>();
  let output = '';
  terminals.start(SHELL_SESSION_ID, INTERACTIVE_SHELL_LAUNCH, {
    onData: (_launchId, data) => {
      output += data;
      const processIds = output.match(STARTED_PROCESS_IDS)?.slice(1).map(Number);
      if (processIds) started.resolve(processIds);
    },
    onExit: () => {},
  });
  terminals.write(SHELL_SESSION_ID, command);
  return started.promise;
}

async function waitForProcessesToEnd(processIds: number[]) {
  const deadline = performance.now() + END_TIMEOUT_MS;
  while (processIds.some(isProcessAlive) && performance.now() < deadline) await setTimeout(END_POLL_MS);
  return processIds.filter(isProcessAlive);
}

function killSurvivors(processIds: number[]) {
  for (const processId of processIds.filter(isProcessAlive)) process.kill(processId, 'SIGKILL');
}
