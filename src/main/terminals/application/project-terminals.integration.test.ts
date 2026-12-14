import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { after, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { type AppNotification, type Project, buildSessionId } from '#shared/contract';
import { createTestCollection, createTestSettings, createTestSystem } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createPtySessions } from '../infrastructure/pty-sessions.ts';
import { startTerminal, stopProjectTerminals } from './project-terminals.ts';

type TerminalDependencies = Parameters<typeof startTerminal>[0];
type PtySessions = ReturnType<typeof createPtySessions>;

const TERMINALS_END_MS = 800;
const SETUP_STARTED_OUTPUT = 'setup started';
const RUNNING_SETUP_COMMAND = `printf '${SETUP_STARTED_OUTPUT}\\n'; sleep 60`;
const HANGUP_FAILING_SETUP_COMMAND = `trap 'kill $!; exit 1' HUP; printf '${SETUP_STARTED_OUTPUT}\\n'; sleep 60 & wait`;
const SETUP_TIMEOUT_MS = 10_000;

describe('startTerminal', () => {
  itParam(
    'keeps the project setting up, with no notification, when ${value.action} stops the running setup',
    [
      { action: 'the quit of devaim', stopSetup: (terminals: PtySessions) => terminals.close() },
      {
        action: 'a restart of the setup',
        stopSetup: (terminals: PtySessions, projectId: string) => terminals.stop(buildSessionId(projectId, 'setup')),
      },
      {
        action: 'the deletion of the project',
        stopSetup: (terminals: PtySessions, projectId: string) => stopProjectTerminals({ terminals }, [projectId]),
      },
    ],
    async ({ stopSetup }) => {
      const { dependencies, terminals, project, setupStarted, setupExited } = setUpSetupTerminal(RUNNING_SETUP_COMMAND);
      await startSetup(dependencies, project.id);
      await setupStarted;

      await Promise.all([stopSetup(terminals, project.id), setupExited]);

      assert.deepEqual(describeSetupOutcome(dependencies, project.id), { status: 'setting-up', notificationTitles: [] });
    },
    { timeout: SETUP_TIMEOUT_MS },
  );

  it(
    'keeps the project setting up, with no notification, when the quit of devaim makes the setup exit with an error',
    { timeout: SETUP_TIMEOUT_MS },
    async () => {
      const { dependencies, terminals, project, setupStarted, setupExited } = setUpSetupTerminal(HANGUP_FAILING_SETUP_COMMAND);
      await startSetup(dependencies, project.id);
      await setupStarted;

      await Promise.all([terminals.close(), setupExited]);

      assert.deepEqual(describeSetupOutcome(dependencies, project.id), { status: 'setting-up', notificationTitles: [] });
    },
  );

  itParam(
    'marks the project as ${value.status} when its setup ends on its own with code ${value.exitCode}',
    [
      { exitCode: 0, status: 'ready', notificationTitles: [] },
      { exitCode: 3, status: 'setup-failed', notificationTitles: ['Setup failed'] },
    ],
    async ({ exitCode, status, notificationTitles }) => {
      const { dependencies, project, setupExited } = setUpSetupTerminal(`exit ${exitCode}`);

      await startSetup(dependencies, project.id);
      await setupExited;

      assert.deepEqual(describeSetupOutcome(dependencies, project.id), { status, notificationTitles });
    },
    { timeout: SETUP_TIMEOUT_MS },
  );

  it(
    'marks the project as setup-failed, with a notification, when the setup started again by a restart ends with an error',
    { timeout: SETUP_TIMEOUT_MS },
    async () => {
      const { dependencies, terminals, project, setupEvents, setupStarted, setupExited } = setUpSetupTerminal(RUNNING_SETUP_COMMAND);
      await startSetup(dependencies, project.id);
      await setupStarted;
      await Promise.all([terminals.stop(buildSessionId(project.id, 'setup')), setupExited]);
      dependencies.settings.update({ setupCommand: 'exit 3' });
      const restartedSetupExited = once(setupEvents, 'terminalExit');

      await startSetup(dependencies, project.id);
      await restartedSetupExited;

      assert.deepEqual(describeSetupOutcome(dependencies, project.id), { status: 'setup-failed', notificationTitles: ['Setup failed'] });
    },
  );
});

describe('stopProjectTerminals', () => {
  it('waits for the terminals of the project to end, so that none outlives its worktree', async () => {
    let haveTerminalsEnded = false;
    const terminals = {
      async stopWithPrefix() {
        await setTimeout(TERMINALS_END_MS);
        haveTerminalsEnded = true;
      },
    };

    await stopProjectTerminals({ terminals }, ['project-1']);

    assert.equal(haveTerminalsEnded, true);
  });
});

function setUpSetupTerminal(setupCommand: string) {
  const directory = createTemporaryDirectory();
  const terminals = createPtySessions();
  after(() => terminals.close());
  const setupEvents = new EventEmitter();
  const setupStarted = Promise.withResolvers<void>();
  let setupOutput = '';
  const dependencies = {
    settings: createTestSettings(directory, { setupCommand }),
    projects: createTestCollection<Project>(directory, 'project'),
    notifications: createTestCollection<AppNotification>(directory, 'notification'),
    desktopNotifier: { isWindowFocused: () => false, show: () => {} },
    system: createTestSystem({ userShell: '/bin/sh' }),
    terminals,
    notify: (event: string, payload: { data?: string }) => {
      if (event === 'terminalData') setupOutput += payload.data;
      if (setupOutput.includes(SETUP_STARTED_OUTPUT)) setupStarted.resolve();
      setupEvents.emit(event, payload);
    },
  } as unknown as TerminalDependencies;
  const project = generateProject({ status: 'setting-up', worktreePath: directory });
  dependencies.projects.insert(project);
  return {
    dependencies,
    terminals,
    project,
    setupEvents,
    setupStarted: setupStarted.promise,
    setupExited: once(setupEvents, 'terminalExit'),
  };
}

function startSetup(dependencies: TerminalDependencies, projectId: string) {
  return startTerminal(dependencies, { projectId, kind: 'setup', cols: 80, rows: 24 });
}

function describeSetupOutcome(dependencies: TerminalDependencies, projectId: string) {
  return {
    status: dependencies.projects.fetch(projectId).status,
    notificationTitles: dependencies.notifications.fetchAll().map(({ title }) => title.key),
  };
}
