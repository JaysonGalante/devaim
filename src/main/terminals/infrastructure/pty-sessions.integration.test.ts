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

  it('lists the terminals that run, by the start of their id', { timeout: TEST_TIMEOUT_MS }, async () => {
    const terminals = createPtySessions();
    after(() => terminals.close());
    for (const sessionId of ['one:shell', 'two:agent', 'one:agent', 'one:setup']) {
      terminals.start(sessionId, SLEEP_LAUNCH, IGNORED_EVENTS);
    }

    const hasEnded = Promise.withResolvers<void>();
    terminals.start('one:review:fresh-review', SHORT_LAUNCH, { ...IGNORED_EVENTS, onExit: () => hasEnded.resolve() });

    await Promise.all([terminals.stop('one:setup'), hasEnded.promise]);

    assert.deepEqual(terminals.listRunning('one:'), ['one:shell', 'one:agent']);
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

  it('stops detached child processes even after their terminal exited on its own', { timeout: TEST_TIMEOUT_MS }, async () => {
    const terminals = createPtySessions();
    after(() => terminals.close());
    const childPid = await startDetachedChildAndExitTerminal(terminals, 'project-detached:agent');
    after(() => killSurvivors([childPid]));

    assert.equal(isProcessAlive(childPid), true);
    assert.equal(terminals.isRunning('project-detached:agent'), false);

    await terminals.stopWithPrefix('project-detached:');

    assert.equal(isProcessAlive(childPid), false);
  });

  it('awaits an already-in-flight stop when stopWithPrefix runs for the same project', { timeout: TEST_TIMEOUT_MS }, async () => {
    const terminals = createPtySessions();
    after(() => terminals.close());
    const command = `trap '' HUP TERM; sh -c 'trap "" HUP TERM; printf "started %s %s\\n" $PPID $$; exec sleep 60'\r`;
    const processIds = await startHangupProofShell(terminals, command);
    after(() => killSurvivors(processIds));

    const firstStop = terminals.stop(SHELL_SESSION_ID);
    await terminals.stopWithPrefix('project:');
    await firstStop;

    assert.deepEqual(processIds.filter(isProcessAlive), []);
  });
});

async function startDetachedChildAndExitTerminal(terminals: ReturnType<typeof createPtySessions>, sessionId: string): Promise<number> {
  const childStarted = Promise.withResolvers<number>();
  const terminalExited = Promise.withResolvers<void>();
  let output = '';
  const script = [
    'const { spawn } = require("node:child_process");',
    'const child = spawn(process.execPath, ["-e", "process.on(\\"SIGHUP\\", () => {}); setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });',
    'child.unref();',
    'console.log("detached " + child.pid);',
  ].join(' ');
  terminals.start(
    sessionId,
    { command: process.execPath, args: ['-e', script], cwd: os.tmpdir(), cols: 80, rows: 24 },
    {
      onData: (_launchId, data) => {
        output += data;
        const match = /detached (\d+)/.exec(output);
        if (match) childStarted.resolve(Number(match[1]));
      },
      onExit: () => terminalExited.resolve(),
    },
  );
  const [childPid] = await Promise.all([childStarted.promise, terminalExited.promise]);
  return childPid;
}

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
