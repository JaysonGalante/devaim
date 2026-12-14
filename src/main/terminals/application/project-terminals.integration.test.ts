import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { TerminalLaunch } from '#main/agents/application/agent-launch.ts';
import { createOpencodeCli } from '#main/integrations/opencode-cli.ts';
import { type AppNotification, type Project, buildSessionId } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { FAKE_BIN_DIRECTORY } from '#test-support/fake-binaries.ts';
import { createTestCollection, createTestSettings, createTestSkillFinder, createTestSystem } from '#test-support/fakes.ts';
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
const OPENCODE_BINARY = '/app/node_modules/@opencode/cli-darwin-arm64/bin/opencode';
const CLAUDE_EXECUTABLE = '/Users/demo/.local/bin/claude';
const CLAUDE_INSTALLER_URL = 'http://127.0.0.1:4000/claude/install.sh';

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
      { exitCode: 3, status: 'setup-failed', notificationTitles: ['notifications.setupFailed.title'] },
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

      assert.deepEqual(describeSetupOutcome(dependencies, project.id), {
        status: 'setup-failed',
        notificationTitles: ['notifications.setupFailed.title'],
      });
    },
  );

  it('resumes the session of the agent on a private OpenCode server, with the model in the config and in the session', async () => {
    const { dependencies, launches, alignedSessionIds } = setUpTerminals();
    const project = generateProject({ model: 'google-vertex/claude-opus-5-5@default', variant: 'high', agentSessionId: 'ses_main' });
    dependencies.projects.insert(project);

    await startTerminal(dependencies, { projectId: project.id, kind: 'agent', cols: 80, rows: 24 });

    const [launch] = launches;
    const config = JSON.parse(launch?.env?.OPENCODE_CONFIG_CONTENT ?? '{}') as { agents?: { build?: { model?: string } } };
    assert.deepEqual(
      { alignedSessionIds, command: launch?.command, args: launch?.args, agentModel: config.agents?.build?.model },
      {
        alignedSessionIds: ['ses_main'],
        command: OPENCODE_BINARY,
        args: [project.worktreePath, '--session', 'ses_main', '--standalone'],
        agentModel: 'google-vertex/claude-opus-5-5@default#high',
      },
    );
  });

  itParam(
    'refuses to start ${value.label} on a model turned off, and leaves its session alone',
    [
      { label: 'the agent', kind: 'agent' },
      { label: 'a review', kind: 'review:functional-review' },
    ],
    async ({ kind }) => {
      const { dependencies, launches, alignedSessionIds } = setUpTerminals();
      dependencies.settings.saveDisabledProviderIds(['anthropic']);
      const project = generateProject({ model: 'anthropic/claude-opus-5-5', agentSessionId: 'ses_main' });
      dependencies.projects.insert(project);

      const act = () => startTerminal(dependencies, { projectId: project.id, kind, cols: 80, rows: 24 });

      await assert.rejects(act, new UserFacingError('errors.agents.modelOff', { model: 'anthropic/claude-opus-5-5' }));
      assert.deepEqual({ launches, alignedSessionIds }, { launches: [], alignedSessionIds: [] });
    },
  );

  it('starts the agent on a model of another provider without listing the models while the free models are off', async () => {
    const { dependencies, launches } = setUpTerminals();
    let listingCount = 0;
    dependencies.opencode.listModels = async () => {
      listingCount += 1;
      return [];
    };
    dependencies.settings.update({ areFreeModelsEnabled: false });
    const project = generateProject({ model: 'anthropic/claude-opus-5-5' });
    dependencies.projects.insert(project);

    await startTerminal(dependencies, { projectId: project.id, kind: 'agent', cols: 80, rows: 24 });

    assert.deepEqual({ listingCount, launchCount: launches.length }, { listingCount: 0, launchCount: 1 });
  });

  it('refuses to start the agent on a free model of OpenCode while the free models are off', async () => {
    const { dependencies, launches } = setUpTerminals();
    dependencies.settings.update({ areFreeModelsEnabled: false });
    const project = generateProject({ model: 'opencode/big-pickle' });
    dependencies.projects.insert(project);

    const act = () => startTerminal(dependencies, { projectId: project.id, kind: 'agent', cols: 80, rows: 24 });

    await assert.rejects(act, new UserFacingError('errors.agents.modelOff', { model: 'opencode/big-pickle' }));
    assert.deepEqual(launches, []);
  });

  itParam(
    'starts ${value.kind} with the arguments of OpenCode 2',
    [
      { kind: 'provider-login', expectedArgs: ['auth', 'login', '--standalone'] },
      { kind: 'mcp-auth:datadog', expectedArgs: ['mcp', 'auth', 'datadog', '--standalone'] },
    ],
    async ({ kind, expectedArgs }) => {
      const { dependencies, launches } = setUpTerminals();

      await startTerminal(dependencies, { projectId: null, kind, cols: 80, rows: 24 });

      assert.deepEqual(
        launches.map(({ command, args, env }) => ({ command, args, env })),
        [{ command: OPENCODE_BINARY, args: expectedArgs, env: { ANTHROPIC_API_KEY: 'sk-ant-demo' } }],
      );
    },
  );

  itParam(
    'starts ${value.terminal} on a new OpenCode database once the private server that starts with it has set it up',
    [
      { terminal: 'the provider sign-in', kind: 'provider-login', startedOutput: 'OpenCode test double: auth login --standalone' },
      { terminal: 'the MCP server log-in', kind: 'mcp-auth:datadog', startedOutput: 'OpenCode test double: mcp auth datadog --standalone' },
    ],
    async ({ kind, startedOutput }) => {
      const { dependencies, readOutput } = setUpTerminalsOnNewDatabase();
      const output = readOutput(buildSessionId(null, kind), startedOutput);

      const [models] = await Promise.all([
        dependencies.opencode.listModels('{}'),
        startTerminal(dependencies, { projectId: null, kind, cols: 80, rows: 24 }),
      ]);

      assert.deepEqual(
        { modelCount: models.length, hasStarted: (await output).includes(startedOutput) },
        { modelCount: 2, hasStarted: true },
      );
    },
    { timeout: SETUP_TIMEOUT_MS },
  );

  it(
    'starts the provider sign-in once when a second click comes while OpenCode sets up a new database',
    { timeout: SETUP_TIMEOUT_MS },
    async () => {
      const { dependencies } = setUpTerminalsOnNewDatabase();
      const request = { projectId: null, kind: 'provider-login', cols: 80, rows: 24 };

      const [first, second] = await Promise.all([startTerminal(dependencies, request), startTerminal(dependencies, request)]);

      assert.equal(second.launchId, first.launchId);
    },
  );

  it('installs Claude Code with the installer it was given', async () => {
    const { dependencies, launches } = setUpTerminals();

    await startTerminal(dependencies, { projectId: null, kind: 'claude-install', cols: 80, rows: 24 });

    assert.deepEqual(
      launches.map(({ command, args }) => ({
        command,
        downloadsTheInstaller: args.at(-1)?.includes(`curl -fsSL '${CLAUDE_INSTALLER_URL}'`),
      })),
      [{ command: 'bash', downloadsTheInstaller: true }],
    );
  });

  it('signs in to the Claude plan with the Claude Code that devaim found, even out of the PATH', async () => {
    const { dependencies, launches } = setUpTerminals();

    await startTerminal(dependencies, { projectId: null, kind: 'claude-login', cols: 80, rows: 24 });

    assert.deepEqual(
      launches.map(({ command, args }) => ({ command, args })),
      [{ command: CLAUDE_EXECUTABLE, args: ['auth', 'login', '--claudeai'] }],
    );
  });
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
    opencode: { binaryPath: OPENCODE_BINARY },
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

function setUpTerminals() {
  const directory = createTemporaryDirectory();
  const launches: TerminalLaunch[] = [];
  const alignedSessionIds: string[] = [];
  const dependencies = {
    ...createTestSkillFinder(directory),
    settings: createTestSettings(directory, { repoPath: directory }),
    projects: createTestCollection<Project>(directory, 'project'),
    notifications: createTestCollection<AppNotification>(directory, 'notification'),
    desktopNotifier: { isWindowFocused: () => false, show: () => {} },
    notify: () => {},
    system: createTestSystem({ isCommandInstalled: () => false }),
    opencode: {
      binaryPath: OPENCODE_BINARY,
      environment: () => ({ ANTHROPIC_API_KEY: 'sk-ant-demo' }),
      waitForDatabase: async () => {},
      fetchMcpServers: async () => ({}),
      listModels: async () => [],
      updateSessionModel: async (sessionId: string) => {
        alignedSessionIds.push(sessionId);
        return null;
      },
    },
    claude: { readMcpServers: () => ({}), findExecutable: () => CLAUDE_EXECUTABLE, installerUrl: CLAUDE_INSTALLER_URL },
    localModels: { isRunning: async () => false },
    agentInstructions: { write: () => null },
    agentEventPluginUrl: 'file:///plugins/devaim-agent-events',
    terminals: {
      isRunning: () => false,
      start: (_sessionId: string, launch: TerminalLaunch) => {
        launches.push(launch);
        return { launchId: 1, replay: '' };
      },
    },
  } as unknown as TerminalDependencies;
  return { dependencies, launches, alignedSessionIds };
}

function setUpTerminalsOnNewDatabase() {
  const { dependencies } = setUpTerminals();
  const home = createTemporaryDirectory();
  const opencodeVariables = { XDG_CONFIG_HOME: home, DEVAIM_FAKE_OPENCODE_DATA: createTemporaryDirectory() };
  const terminals = createPtySessions();
  after(() => terminals.close());
  const outputs = new EventEmitter();
  Object.assign(dependencies, {
    opencode: createOpencodeCli({
      binaryPath: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
      homedir: home,
      environment: () => opencodeVariables,
    }),
    terminals,
    notify: (event: string, payload: { sessionId: string; data?: string }) => outputs.emit(event, payload),
  });
  return { dependencies, readOutput: (sessionId: string, awaitedOutput: string) => readOutput(outputs, sessionId, awaitedOutput) };
}

function readOutput(outputs: EventEmitter, sessionId: string, awaitedOutput: string): Promise<string> {
  let output = '';
  return new Promise((resolve) => {
    outputs.on('terminalData', (payload: { sessionId: string; data: string }) => {
      if (payload.sessionId !== sessionId) return;
      output += payload.data;
      if (output.includes(awaitedOutput)) resolve(output);
    });
    outputs.on('terminalExit', (payload: { sessionId: string }) => {
      if (payload.sessionId === sessionId) resolve(output);
    });
  });
}
