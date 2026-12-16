import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { TerminalLaunch } from '#main/agents/application/agent-launch.ts';
import { deleteLocalModel } from '#main/agents/application/agent-services.ts';
import { clearStaleVariants } from '#main/agents/application/stale-variants.ts';
import { createOpencodeCli } from '#main/integrations/opencode-cli.ts';
import { type AppNotification, type Project, type ScheduledTask, buildSessionId } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { FAKE_BIN_DIRECTORY } from '#test-support/fake-binaries.ts';
import {
  createScriptedConfirmation,
  createTestCollection,
  createTestSettings,
  createTestSkillFinder,
  createTestSystem,
} from '#test-support/fakes.ts';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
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

  it('starts the agent on an available model of another provider while the free models are off', async () => {
    const { dependencies, launches } = setUpTerminals();
    dependencies.settings.update({ areFreeModelsEnabled: false });
    const project = generateProject({ model: 'anthropic/claude-opus-5-5' });
    dependencies.projects.insert(project);

    await startTerminal(dependencies, { projectId: project.id, kind: 'agent', cols: 80, rows: 24 });

    assert.equal(launches.length, 1);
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
    'refuses to start ${value.label} when the saved model is not available, naming the model',
    [
      { label: 'the agent', kind: 'agent' },
      { label: 'a review', kind: 'review:functional-review' },
    ],
    async ({ kind }) => {
      const { dependencies, launches, alignedSessionIds } = setUpTerminals();
      const project = generateProject({ model: 'ollama/qwen3:4b', variant: null, agentSessionId: 'ses_main' });
      dependencies.projects.insert(project);

      const act = () => startTerminal(dependencies, { projectId: project.id, kind, cols: 80, rows: 24 });

      await assert.rejects(act, new UserFacingError('errors.agents.modelUnavailable', { model: 'ollama/qwen3:4b' }));
      assert.deepEqual({ launches, alignedSessionIds }, { launches: [], alignedSessionIds: [] });
    },
  );

  it('refuses to start the agent when the saved effort is not offered by the model', async () => {
    const { dependencies, launches } = setUpTerminals();
    let listCalls = 0;
    const listModels = dependencies.opencode.listModels;
    dependencies.opencode.listModels = async (configContent) => {
      listCalls += 1;
      return listModels(configContent);
    };
    const project = generateProject({ model: 'claude-agent/opus', variant: 'xhigh' });
    dependencies.projects.insert(project);

    const act = () => startTerminal(dependencies, { projectId: project.id, kind: 'agent', cols: 80, rows: 24 });

    await assert.rejects(act, new UserFacingError('errors.agents.variantUnavailable', { model: 'claude-agent/opus', variant: 'xhigh' }));
    assert.deepEqual({ launches, listCalls }, { launches: [], listCalls: 1 });
  });

  it('starts cleanly when startup clearStaleVariants clears an unoffered effort on the shared catalog fetch', async () => {
    const { dependencies, launches } = setUpTerminals();
    const project = generateProject({ model: 'claude-agent/opus', variant: 'xhigh', agentSessionId: null });
    dependencies.projects.insert(project);
    const tasks = createTestCollection<ScheduledTask>(createTemporaryDirectory(), 'task');
    const catalogGate = Promise.withResolvers<void>();
    const listModels = dependencies.opencode.listModels;
    dependencies.opencode.listModels = async (configContent) => {
      await catalogGate.promise;
      return listModels(configContent);
    };

    const cleanup = clearStaleVariants({
      settings: dependencies.settings,
      projects: dependencies.projects,
      tasks,
      opencode: dependencies.opencode,
      localModels: dependencies.localModels,
    });
    const starting = startTerminal(dependencies, { projectId: project.id, kind: 'agent', cols: 80, rows: 24 });
    catalogGate.resolve();
    await Promise.all([cleanup, starting]);

    const [launch] = launches;
    const config = JSON.parse(launch?.env?.OPENCODE_CONFIG_CONTENT ?? '{}') as { model?: string; agents?: { build?: { model?: string } } };
    assert.deepEqual(
      { storedVariant: dependencies.projects.fetch(project.id).variant, model: config.model, agentModel: config.agents?.build?.model },
      { storedVariant: null, model: 'claude-agent/opus', agentModel: 'claude-agent/opus' },
    );
  });

  it('starts a new project on claude-agent/opus with provider policy locked after an Ollama model is deleted', async () => {
    const { dependencies, launches } = setUpTerminals();
    let ollamaModels = [generateOllamaModel({ name: 'qwen3:4b' })];
    dependencies.localModels = {
      baseUrl: 'http://127.0.0.1:11434',
      isRunning: async () => ollamaModels.length > 0,
      listModels: async () => ollamaModels,
      deleteModel: async (name: string) => {
        ollamaModels = ollamaModels.filter((model) => model.name !== name);
      },
    } as unknown as TerminalDependencies['localModels'];
    dependencies.opencode.listModels = async () => [
      { id: 'claude-agent/opus', name: 'Opus 5.5', providerId: 'claude-agent', variants: ['low', 'medium', 'high', 'max'] },
      ...ollamaModels.map((model) => ({ id: `ollama/${model.name}`, name: model.name, providerId: 'ollama', variants: [] })),
    ];
    dependencies.settings.update({ defaultModel: 'claude-agent/opus', defaultVariant: 'high', areFreeModelsEnabled: false });
    dependencies.settings.saveDisabledProviderIds(['ollama', 'google-vertex']);

    const deleted = await deleteLocalModel(
      { ...dependencies, confirmation: createScriptedConfirmation([true]) } as Parameters<typeof deleteLocalModel>[0],
      'qwen3:4b',
    );
    const project = generateProject({ model: 'claude-agent/opus', variant: 'high', agentSessionId: null });
    dependencies.projects.insert(project);

    await startTerminal(dependencies, { projectId: project.id, kind: 'agent', cols: 80, rows: 24 });

    const [launch] = launches;
    const config = JSON.parse(launch?.env?.OPENCODE_CONFIG_CONTENT ?? '{}') as {
      model?: string;
      agents?: { build?: { model?: string } };
      policies?: Array<{ action: string; resource: string; effect: string }>;
    };
    assert.deepEqual(
      {
        deleted,
        defaultModel: dependencies.settings.fetch().defaultModel,
        model: config.model,
        agentModel: config.agents?.build?.model,
        providerLock: config.policies?.slice(0, 2),
      },
      {
        deleted: true,
        defaultModel: 'claude-agent/opus',
        model: 'claude-agent/opus#high',
        agentModel: 'claude-agent/opus#high',
        providerLock: [
          { action: 'provider.use', resource: '*', effect: 'deny' },
          { action: 'provider.use', resource: 'claude-agent', effect: 'allow' },
        ],
      },
    );
  });

  it('starts mcp-auth with the arguments of OpenCode 2', async () => {
    const { dependencies, launches } = setUpTerminals();

    await startTerminal(dependencies, { projectId: null, kind: 'mcp-auth:datadog', cols: 80, rows: 24 });

    assert.deepEqual(
      launches.map(({ command, args, env }) => ({ command, args, env })),
      [{ command: OPENCODE_BINARY, args: ['mcp', 'auth', 'datadog', '--standalone'], env: { ANTHROPIC_API_KEY: 'sk-ant-demo' } }],
    );
  });

  it(
    'starts the MCP server log-in on a new OpenCode database once the private server that starts with it has set it up',
    { timeout: SETUP_TIMEOUT_MS },
    async () => {
      const kind = 'mcp-auth:datadog';
      const startedOutput = 'OpenCode test double: mcp auth datadog --standalone';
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
  );

  it(
    'starts the MCP server log-in once when a second click comes while OpenCode sets up a new database',
    { timeout: SETUP_TIMEOUT_MS },
    async () => {
      const { dependencies } = setUpTerminalsOnNewDatabase();
      const request = { projectId: null, kind: 'mcp-auth:datadog', cols: 80, rows: 24 };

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
      listModels: async () => [
        {
          id: 'google-vertex/claude-opus-5-5@default',
          name: 'Claude Opus 5.5',
          providerId: 'google-vertex',
          variants: ['low', 'high', 'max'],
        },
        { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5', providerId: 'anthropic', variants: ['high', 'max'] },
        { id: 'claude-agent/opus', name: 'Opus 5.5', providerId: 'claude-agent', variants: ['low', 'medium', 'high', 'max'] },
      ],
      updateSessionModel: async (sessionId: string) => {
        alignedSessionIds.push(sessionId);
        return null;
      },
    },
    claude: { readMcpServers: () => ({}), findExecutable: () => CLAUDE_EXECUTABLE, installerUrl: CLAUDE_INSTALLER_URL },
    localModels: { isRunning: async () => false },
    agentInstructions: { write: () => null },
    memoryFiles: { indexPath: () => path.join(directory, 'memories', 'MEMORY.md') },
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
