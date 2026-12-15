import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, after, describe, it } from 'node:test';
import type { ElectronApplication } from 'playwright';
import { FAKE_BIN_DIRECTORY, writeFakeProgram } from '#test-support/fake-binaries.ts';
import { createTemporaryDirectory, removeTemporaryDirectory } from '#test-support/temporary.ts';
import { launchDevaim } from './launch-devaim.ts';
import { isProcessAlive, listProcessTree, readProcessStart } from './process-tree.ts';
import { startAgentAndHangupProofShell, startAgentAndShell } from './project-steps.ts';
import { RUN_DIRECTORY_PREFIX, type RunOwner, removeFinishedRunDirectories, writeRunOwner } from './run-directory.ts';
import { RUN_MARKER_VARIABLE, buildRunMarkerArgument } from './run-processes.ts';

const QUICK_CLOSE_TIMEOUT_MS = 500;
const LONG_AGO = 'Thu Jan  1 00:00:00 1970';

describe('closing devaim in a test', () => {
  it('ends every process of the app, terminals included, when the app does not quit in time', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startAgentAndHangupProofShell(devaim);
    await preventQuit(devaim.app);
    const appProcessIds = listProcessTree(devaim.app.process());

    const { hasQuitInTime } = await devaim.close({ timeoutMs: QUICK_CLOSE_TIMEOUT_MS });

    assert.deepEqual(
      { hasQuitInTime, survivingProcessIds: appProcessIds.filter(isProcessAlive) },
      { hasQuitInTime: false, survivingProcessIds: [] },
    );
  });
});

describe('removing the folder of a run', () => {
  it('quits devaim even when the processes of the run cannot be listed', async (context) => {
    const devaim = await launchDevaim();
    const appProcess = devaim.app.process();
    after(() => {
      appProcess.kill('SIGKILL');
      removeTemporaryDirectory(devaim.rootPath);
    });
    const restoreProcessListing = breakProcessListing(context);

    const closing = devaim.close().finally(restoreProcessListing);

    await assert.rejects(closing);
    assert.equal(appProcess.exitCode !== null || appProcess.signalCode !== null, true);
  });

  it('ends a process of the run still writing in its folder before it removes the folder', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const writer = startWriterIn(path.join(devaim.rootPath, 'home'), { runRoot: devaim.rootPath });
    after(() => writer.kill('SIGKILL'));

    await devaim.close();

    assert.deepEqual(
      { isFolderLeft: fs.existsSync(devaim.rootPath), isWriterAlive: writer.exitCode === null && writer.signalCode === null },
      { isFolderLeft: false, isWriterAlive: false },
    );
  });

  it('removes the folder of a run whose test process ended, with its processes, and keeps the others', async () => {
    const finishedRun = createRunDirectoryOwnedBy({ processId: findEndedProcessId(), startedAt: LONG_AGO });
    const runningRun = createRunDirectoryOwnedBy({ processId: process.pid, startedAt: readProcessStart(process.pid) ?? '' });
    const unmarkedRun = createTemporaryDirectory(RUN_DIRECTORY_PREFIX);
    const writer = startWriterIn(finishedRun, { runRoot: finishedRun });
    after(() => writer.kill('SIGKILL'));

    await removeFinishedRunDirectories();

    assert.deepEqual(
      {
        isFinishedRunLeft: fs.existsSync(finishedRun),
        isWriterAlive: writer.exitCode === null && writer.signalCode === null,
        isRunningRunLeft: fs.existsSync(runningRun),
        isUnmarkedRunLeft: fs.existsSync(unmarkedRun),
      },
      { isFinishedRunLeft: false, isWriterAlive: false, isRunningRunLeft: true, isUnmarkedRunLeft: true },
    );
  });
});

describe('removing the folders of finished runs', () => {
  it('leaves alone a process without the marker of the run that works in its folder, and keeps the folder', async () => {
    const finishedRun = createRunDirectoryOwnedBy({ processId: findEndedProcessId(), startedAt: LONG_AGO });
    const developerShell = startIdleProcessIn(finishedRun);
    after(() => developerShell.kill('SIGKILL'));

    await removeFinishedRunDirectories();

    assert.deepEqual(
      { isFolderLeft: fs.existsSync(finishedRun), isProcessAlive: developerShell.exitCode === null && developerShell.signalCode === null },
      { isFolderLeft: true, isProcessAlive: true },
    );
  });

  it('removes the folder of a run whose process ID now belongs to another process', async () => {
    const reusedRun = createRunDirectoryOwnedBy({ processId: process.pid, startedAt: LONG_AGO });

    await removeFinishedRunDirectories();

    assert.equal(fs.existsSync(reusedRun), false);
  });

  it('removes the other folders when one cannot be removed', async () => {
    const lockedRun = createRunDirectoryOwnedBy({ processId: findEndedProcessId(), startedAt: LONG_AGO });
    const otherRun = createRunDirectoryOwnedBy({ processId: findEndedProcessId(), startedAt: LONG_AGO });
    const lockedFolder = path.join(lockedRun, 'locked');
    fs.mkdirSync(lockedFolder);
    fs.writeFileSync(path.join(lockedFolder, 'file'), '');
    fs.chmodSync(lockedFolder, 0o555);

    const removing = removeFinishedRunDirectories().finally(() => fs.chmodSync(lockedFolder, 0o755));

    await removing;
    assert.deepEqual(
      { isLockedRunLeft: fs.existsSync(lockedRun), isOtherRunLeft: fs.existsSync(otherRun) },
      { isLockedRunLeft: true, isOtherRunLeft: false },
    );
  });
});

describe('keeping devaim away from the tools of the machine', () => {
  it('gives the login shells of devaim its PATH, with the fakes first', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const shellRows = await startAgentAndShell(devaim);
    const homePath = path.join(devaim.rootPath, 'home');

    await devaim.page.keyboard.type('printf "%s" "$PATH" > ~/shell-path.txt; command -v gh > ~/shell-gh.txt; echo saved-$((6 * 7))');
    await devaim.page.keyboard.press('Enter');
    await shellRows.getByText('saved-42').waitFor();

    assert.deepEqual(
      {
        shellPath: fs.readFileSync(path.join(homePath, 'shell-path.txt'), 'utf8'),
        ghPath: fs.readFileSync(path.join(homePath, 'shell-gh.txt'), 'utf8').trim(),
      },
      { shellPath: await devaim.app.evaluate(() => process.env.PATH), ghPath: path.join(FAKE_BIN_DIRECTORY, 'gh') },
    );
  });

  it('keeps the OpenCode config and the provider keys of the developer away from devaim', async () => {
    const savedVariables = setTestVariables({ OPENCODE_CONFIG_CONTENT: '{"providers":{}}', OPENAI_API_KEY: 'sk-developer-key' });
    const launching = launchDevaim().finally(() => setTestVariables(savedVariables));
    const devaim = await launching;
    after(() => devaim.close());

    const appVariables = await devaim.app.evaluate(() => ({
      OPENCODE_CONFIG_CONTENT: process.env.OPENCODE_CONFIG_CONTENT ?? null,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? null,
    }));

    assert.deepEqual(appVariables, { OPENCODE_CONFIG_CONTENT: null, OPENAI_API_KEY: null });
  });

  it('refuses to start devaim when a folder outside the fakes is on its PATH', async () => {
    const foreignDirectory = createTemporaryDirectory();

    const launching = launchDevaim({ environment: { PATH: [foreignDirectory, '/usr/bin', '/bin'].join(path.delimiter) } });
    after(() =>
      launching.then(
        (devaim) => devaim.close(),
        () => {},
      ),
    );

    await assert.rejects(launching, { message: `devaim would run tools from outside the fakes: its PATH holds ${foreignDirectory}.` });
  });

  it('fails the test when a script from outside the fakes still runs at its end, even through a system shell', async () => {
    const foreignScript = writeFakeProgram('echo "foreign $((6 * 7))"; sleep 60', { name: 'tool' });
    const devaim = await launchDevaim();
    after(() => devaim.close().catch(() => {}));
    const shellRows = await startAgentAndShell(devaim);
    await devaim.page.keyboard.type(`/bin/sh '${foreignScript}'`);
    await devaim.page.keyboard.press('Enter');
    await shellRows.getByText('foreign 42').waitFor();

    const closing = devaim.close();

    await assert.rejects(closing, { message: `devaim ran tools from outside the fakes: ${foreignScript}.` });
  });

  it('fails the test when a program from outside the fakes still runs at its end', async () => {
    const foreignProgram = copyNodeOutsideTheFakes();
    const devaim = await launchDevaim();
    after(() => devaim.close().catch(() => {}));
    const shellRows = await startAgentAndShell(devaim);
    await devaim.page.keyboard.type(`'${foreignProgram}' -e 'console.log("foreign", 6 * 7); setInterval(() => {}, 1000)'`);
    await devaim.page.keyboard.press('Enter');
    await shellRows.getByText('foreign 42').waitFor();

    const closing = devaim.close();

    await assert.rejects(closing, { message: `devaim ran tools from outside the fakes: ${foreignProgram}.` });
  });
});

function startWriterIn(directory: string, { runRoot }: { runRoot: string }) {
  const modelsPath = path.join(directory, '.ollama', 'models');
  const writing = `setInterval(() => { fs.mkdirSync(${JSON.stringify(modelsPath)}, { recursive: true }); fs.writeFileSync(${JSON.stringify(path.join(modelsPath, 'blob'))}, 'x'); }, 10)`;
  return spawn(process.execPath, ['-e', `const fs = require('node:fs'); ${writing}`, '--', buildRunMarkerArgument(runRoot)], {
    cwd: directory,
    stdio: 'ignore',
    env: { ...process.env, [RUN_MARKER_VARIABLE]: runRoot },
  });
}

function startIdleProcessIn(directory: string) {
  return spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd: directory, stdio: 'ignore' });
}

function setTestVariables(variables: Record<string, string | undefined>): Record<string, string | undefined> {
  const savedVariables = Object.fromEntries(Object.keys(variables).map((name) => [name, process.env[name]]));
  for (const [name, value] of Object.entries(variables)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  return savedVariables;
}

function createRunDirectoryOwnedBy(owner: RunOwner): string {
  const root = createTemporaryDirectory(RUN_DIRECTORY_PREFIX);
  writeRunOwner(root, owner);
  return root;
}

function findEndedProcessId(): number {
  return spawnSync(process.execPath, ['-e', '']).pid;
}

function copyNodeOutsideTheFakes(): string {
  const programPath = path.join(createTemporaryDirectory(), 'node');
  fs.copyFileSync(process.execPath, programPath, fs.constants.COPYFILE_FICLONE);
  return programPath;
}

async function preventQuit(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ app: electronApp }) => {
    electronApp.on('will-quit', (event) => event.preventDefault());
  });
}

function breakProcessListing(context: TestContext): () => void {
  if (process.platform === 'darwin') {
    const testPath = process.env.PATH;
    process.env.PATH = '';
    return () => {
      process.env.PATH = testPath;
    };
  }
  const originalReaddirSync = fs.readdirSync.bind(fs);
  const mocked = context.mock.method(fs, 'readdirSync', ((target: fs.PathLike, ...rest: unknown[]) => {
    if (target === '/proc') throw new Error("Cannot read '/proc'.");
    return (originalReaddirSync as (...args: unknown[]) => unknown)(target, ...rest);
  }) as typeof fs.readdirSync);
  return () => mocked.mock.restore();
}
