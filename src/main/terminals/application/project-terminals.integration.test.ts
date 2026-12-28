import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { setImmediate, setTimeout } from 'node:timers/promises';
import type { TerminalLaunch } from '#main/agents/application/agent-launch.ts';
import { deleteLocalModel } from '#main/agents/application/agent-services.ts';
import { fetchModelCatalog } from '#main/agents/application/model-catalog.ts';
import { clearStaleVariants } from '#main/agents/application/stale-variants.ts';
import type { SessionModel } from '#main/agents/domain/session-model.ts';
import {
  type AppNotification,
  type DevaimEvents,
  type Project,
  type ProjectActivity,
  type ScheduledTask,
  buildSessionId,
} from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import {
  createClosedConversations,
  createScriptedConfirmation,
  createTestCollection,
  createTestModelCatalogStore,
  createTestSettings,
  createTestSkillFinder,
  createTestSystem,
} from '#test-support/fakes.ts';
import { generateOllamaModel } from '#test-support/generators/ollama-model.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createIdleAgent, createIdleConversation } from '#test-support/running-agent.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createTestOpencode } from '#test-support/test-opencode.ts';
import { createPtySessions } from '../infrastructure/pty-sessions.ts';
import type { TerminalSessions } from './ports.ts';
import { sendToAgent, startTerminal, stopProjectPrograms } from './project-terminals.ts';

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

const ISO_DATE = /\d{4}-\d\d-\d\dT[\d:.]+Z/;

// The kind of the terminal of a review whose skill is there.
const REVIEW = 'review:fresh-review';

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
        stopSetup: (terminals: PtySessions, projectId: string) =>
          stopProjectPrograms({ terminals, openConversations: createClosedConversations() }, [projectId]),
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

  it('cleans up the created session when starting the terminal throws', async () => {
    const { dependencies, createdSessions, deletedSessions } = setUpTerminals();
    dependencies.terminals.start = () => {
      throw new Error('pty spawn failed');
    };
    const project = generateProject({ model: 'claude-agent/opus', variant: 'high' });
    dependencies.projects.insert(project);

    await assert.rejects(
      () => startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 }),
      /pty spawn failed/,
    );

    assert.deepEqual({ createdCount: createdSessions.length, deletedSessions }, { createdCount: 1, deletedSessions: ['ses_created_1'] });
  });

  it('aborts and cleans up the created session when the project moves mid-launch', async () => {
    const { dependencies, launches, deletedSessions } = setUpTerminals();
    const createStarted = Promise.withResolvers<void>();
    const createGate = Promise.withResolvers<void>();
    const createSession = dependencies.opencode.createSession;
    dependencies.opencode.createSession = async (directory, model) => {
      createStarted.resolve();
      await createGate.promise;
      return createSession(directory, model);
    };
    const project = generateProject({ model: 'claude-agent/opus', variant: 'high' });
    dependencies.projects.insert(project);

    const starting = startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });
    await createStarted.promise;
    dependencies.projects.update(project.id, { worktreePath: '/tmp/moved-worktree' });
    createGate.resolve();

    await assert.rejects(() => starting, /moved while starting its terminal/);
    assert.deepEqual({ launches, deletedSessions }, { launches: [], deletedSessions: ['ses_created_1'] });
  });

  it('shares a single failure across three concurrent starts without creating duplicate sessions', async () => {
    const { dependencies, launches } = setUpTerminals();
    let createAttempts = 0;
    const createGate = Promise.withResolvers<void>();
    dependencies.opencode.createSession = async () => {
      createAttempts += 1;
      await createGate.promise;
      throw new Error('OpenCode server crashed');
    };
    const project = generateProject({ model: 'claude-agent/opus', variant: 'high' });
    dependencies.projects.insert(project);
    const request = { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 };

    const starts = Promise.allSettled([
      startTerminal(dependencies, request),
      startTerminal(dependencies, request),
      startTerminal(dependencies, request),
    ]);
    createGate.resolve();
    const results = await starts;

    assert.deepEqual(
      {
        createAttempts,
        launches,
        statuses: results.map((result) => result.status),
      },
      { createAttempts: 1, launches: [], statuses: ['rejected', 'rejected', 'rejected'] },
    );
  });

  it('creates a session with the model of the project for a review, and leaves that of the agent', async () => {
    const { dependencies, createdSessions } = setUpTerminals();
    const project = generateProject({ model: 'claude-agent/opus', variant: 'high', agentSessionId: 'ses_main' });
    dependencies.projects.insert(project);

    await startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });

    assert.deepEqual(
      { createdSessions, agentSessionId: dependencies.projects.fetch(project.id).agentSessionId },
      {
        createdSessions: [
          {
            id: 'ses_created_1',
            directory: project.worktreePath,
            model: { providerID: 'claude-agent', id: 'opus', variant: 'high' },
          },
        ],
        agentSessionId: 'ses_main',
      },
    );
  });

  itParam(
    'runs a review on a private OpenCode server, in the folder of the project and in its session, ${value.label}',
    [
      { label: 'and asks for each permission', isAutoMode: false, autoArgs: [] },
      { label: 'and allows each permission in auto mode', isAutoMode: true, autoArgs: ['--auto'] },
    ],
    async ({ isAutoMode, autoArgs }) => {
      const { dependencies, launches } = setUpTerminals();
      const project = generateProject({ worktreePath: '/worktrees/main', isAutoMode });
      dependencies.projects.insert(project);

      await startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });

      const [{ command, args, cwd, env } = {}] = launches;
      const prompt = args?.at(-2) ?? '';
      assert.deepEqual(
        { command, args, cwd, apiKey: env?.ANTHROPIC_API_KEY, isPromptOfReview: prompt.includes('Follow the fresh-review instructions') },
        {
          command: OPENCODE_BINARY,
          args: ['/worktrees/main', ...autoArgs, '--session', 'ses_created_1', '--prompt', prompt, '--standalone'],
          cwd: '/worktrees/main',
          apiKey: 'sk-ant-demo',
          isPromptOfReview: true,
        },
      );
    },
  );

  it('refuses to start a review when its skill is missing, without creating a session', async () => {
    const { dependencies, launches, createdSessions } = setUpTerminals();
    const project = generateProject({ model: 'claude-agent/opus', variant: 'high' });
    dependencies.projects.insert(project);

    const act = () => startTerminal(dependencies, { projectId: project.id, kind: 'review:functional-review', cols: 80, rows: 24 });

    await assert.rejects(act, new UserFacingError('errors.agents.skillNotFound', { skill: 'functional-review' }));
    assert.deepEqual({ launches, createdSessions }, { launches: [], createdSessions: [] });
  });

  it('creates only one session when two concurrent starts arrive for a review', async () => {
    const { dependencies, launches, createdSessions } = setUpTerminals();
    const createGate = Promise.withResolvers<void>();
    const createSession = dependencies.opencode.createSession;
    dependencies.opencode.createSession = async (directory, model) => {
      await createGate.promise;
      return createSession(directory, model);
    };
    const project = generateProject({ model: 'claude-agent/opus', variant: 'high' });
    dependencies.projects.insert(project);
    const request = { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 };

    const starts = Promise.all([startTerminal(dependencies, request), startTerminal(dependencies, request)]);
    createGate.resolve();
    const [first, second] = await starts;

    assert.deepEqual(
      { createdCount: createdSessions.length, launchCount: launches.length, sameLaunchId: first.launchId === second.launchId },
      { createdCount: 1, launchCount: 1, sameLaunchId: true },
    );
  });

  it('leaves no session behind when devaim cannot write in the folder of the project', async () => {
    const { dependencies, createdSessions, launches } = setUpTerminals();
    const project = generateProject({ agentSessionId: null });
    dependencies.projects.insert(project);
    dependencies.devaimFiles.write = () => {
      throw new Error('EACCES: permission denied');
    };

    const act = () => startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });

    await assert.rejects(act, new Error('EACCES: permission denied'));
    assert.deepEqual({ createdSessions, launches }, { createdSessions: [], launches: [] });
  });

  it('gives a review the plugin of the reviews, with a file that says that it works', async () => {
    const { dependencies, launches, writtenFiles } = setUpTerminals();
    const project = generateProject({ worktreePath: '/worktrees/main' });
    dependencies.projects.insert(project);

    await startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });

    const env = launches[0]?.env;
    const { plugins } = JSON.parse(env?.OPENCODE_CONFIG_CONTENT ?? '{}') as { plugins?: string[] };
    const written = writtenFiles.map(({ file, content }) => ({ file, content: content.replace(ISO_DATE, 'now') }));
    assert.deepEqual(
      { activityFile: env?.DEVAIM_ACTIVITY_FILE, plugins, written },
      {
        activityFile: '/worktrees/main/.devaim/reviews/fresh-review.activity.json',
        plugins: ['file:///plugins/devaim-activity'],
        written: [{ file: 'reviews/fresh-review.activity.json', content: '{"isWorking":true,"isWaitingForUser":false,"since":"now"}' }],
      },
    );
  });

  it('keeps the session of a review that runs, when the window cannot be told', async () => {
    const { dependencies, createdSessions, deletedSessions } = setUpTerminals();
    const project = generateProject({ agentSessionId: null });
    dependencies.projects.insert(project);
    const { notify } = dependencies;
    dependencies.notify = (event, payload) => {
      if (event === 'projectActivityChanged') throw new Error('The window is gone');
      notify(event, payload);
    };

    await startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 }).catch(() => {});

    assert.deepEqual({ deletedSessions, createdCount: createdSessions.length }, { deletedSessions: [], createdCount: 1 });
  });

  it('tells the window that a review works once it runs, then that nothing does once it ended', async () => {
    const { dependencies, activities, endSession } = setUpTerminals();
    const project = generateProject();
    dependencies.projects.insert(project);

    await startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });
    endSession(buildSessionId(project.id, REVIEW));

    assert.deepEqual(
      activities.map((activity) => (activity.kind === 'idle' ? activity : { kind: activity.kind, reviewId: activity.reviewId })),
      [
        { kind: 'working', reviewId: 'fresh-review' },
        { kind: 'idle', lastTurn: null },
      ],
    );
  });

  it('refuses to start a review on a model turned off, without a session', async () => {
    const { dependencies, launches, createdSessions } = setUpTerminals();
    dependencies.settings.saveDisabledProviderIds(['anthropic']);
    const project = generateProject({ model: 'anthropic/claude-opus-5-5' });
    dependencies.projects.insert(project);

    const act = () => startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });

    await assert.rejects(act, new UserFacingError('errors.agents.modelOff', { model: 'anthropic/claude-opus-5-5' }));
    assert.deepEqual({ launches, createdSessions }, { launches: [], createdSessions: [] });
  });

  it('starts a review on an available model of another provider while the free models are off', async () => {
    const { dependencies, launches } = setUpTerminals();
    dependencies.settings.update({ areFreeModelsEnabled: false });
    const project = generateProject({ model: 'anthropic/claude-opus-5-5' });
    dependencies.projects.insert(project);

    await startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });

    assert.equal(launches.length, 1);
  });

  it('refuses to start a review on a free model of OpenCode while the free models are off', async () => {
    const { dependencies, launches } = setUpTerminals();
    dependencies.settings.update({ areFreeModelsEnabled: false });
    const project = generateProject({ model: 'opencode/big-pickle' });
    dependencies.projects.insert(project);

    const act = () => startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });

    await assert.rejects(act, new UserFacingError('errors.agents.modelOff', { model: 'opencode/big-pickle' }));
    assert.deepEqual(launches, []);
  });

  it('refuses to start a review when the saved model is not available, naming the model, without a session', async () => {
    const { dependencies, launches, createdSessions } = setUpTerminals();
    const project = generateProject({ model: 'ollama/qwen3:4b', variant: null });
    dependencies.projects.insert(project);

    const act = () => startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });

    await assert.rejects(act, new UserFacingError('errors.agents.modelUnavailable', { model: 'ollama/qwen3:4b' }));
    assert.deepEqual({ launches, createdSessions }, { launches: [], createdSessions: [] });
  });

  itParam(
    'waits for the models that OpenCode lists now to start a review on ${value.title} that the last run did not have',
    [
      { title: 'a model', lastModel: { id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: ['high'] } },
      { title: 'an effort', lastModel: { id: 'claude-agent/opus', name: 'Opus 5.5', providerId: 'claude-agent', variants: ['low'] } },
    ],
    async ({ lastModel }) => {
      const { dependencies, launches } = setUpTerminals();
      await fetchModelCatalog({ ...dependencies, opencode: { listModels: async () => [lastModel] } }, { refresh: false });
      const { listModels } = dependencies.opencode;
      dependencies.opencode.listModels = (configContent) => setImmediate().then(() => listModels(configContent));
      const project = generateProject({ model: 'claude-agent/opus', variant: 'high' });
      dependencies.projects.insert(project);

      await startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });

      assert.equal(launches.length, 1);
    },
  );

  it('refuses to start a review when the saved effort is not offered by the model', async () => {
    const { dependencies, launches } = setUpTerminals();
    let listCalls = 0;
    const listModels = dependencies.opencode.listModels;
    dependencies.opencode.listModels = async (configContent) => {
      listCalls += 1;
      return listModels(configContent);
    };
    const project = generateProject({ model: 'claude-agent/opus', variant: 'xhigh' });
    dependencies.projects.insert(project);

    const act = () => startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });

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
      savedModelCatalog: dependencies.savedModelCatalog,
    });
    const starting = startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });
    catalogGate.resolve();
    await Promise.all([cleanup, starting]);

    const [launch] = launches;
    const config = JSON.parse(launch?.env?.OPENCODE_CONFIG_CONTENT ?? '{}') as { model?: string; agents?: { build?: { model?: string } } };
    assert.deepEqual(
      { storedVariant: dependencies.projects.fetch(project.id).variant, model: config.model, agentModel: config.agents?.build?.model },
      { storedVariant: null, model: 'claude-agent/opus', agentModel: 'claude-agent/opus' },
    );
  });

  it('starts a review on claude-agent/opus with provider policy locked after an Ollama model is deleted', async () => {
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
    const project = generateProject({ model: 'claude-agent/opus', variant: 'high' });
    dependencies.projects.insert(project);

    await startTerminal(dependencies, { projectId: project.id, kind: REVIEW, cols: 80, rows: 24 });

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

describe('stopProjectPrograms', () => {
  it('waits for the agent and the terminals of the project to end, so that none outlives its worktree', async () => {
    const ended: string[] = [];
    const end = async (name: string) => {
      await setTimeout(TERMINALS_END_MS);
      ended.push(name);
    };
    const dependencies = {
      terminals: { stopWithPrefix: (prefix: string) => end(`terminals of ${prefix}`) },
      openConversations: { close: (projectIds: string[]) => end(`agents of ${projectIds.join()}`) },
    };

    await stopProjectPrograms(dependencies, ['project-1']);

    assert.deepEqual(ended.sort(), ['agents of project-1', 'terminals of project-1:']);
  });
});

describe('sendToAgent', () => {
  itParam(
    'gives the message to the agent, and types nothing in its terminal, when ${value.label}',
    [
      { label: 'the project has a session', agentSessionId: 'ses_main' },
      { label: 'the user deleted the session of the project', agentSessionId: null },
    ],
    async ({ agentSessionId }) => {
      const { dependencies, project, sent, written } = setUpAgent({ runningKinds: ['agent'], agentSessionId });

      await sendToAgent(dependencies, project.id, 'Fix the count.');

      assert.deepEqual(
        { sent, written },
        { sent: [{ projectId: project.id, message: { sessionId: agentSessionId, text: 'Fix the count.' } }], written: [] },
      );
    },
  );

  it('gives the message to the agent of an open conversation', async () => {
    const { dependencies, project, sent } = setUpAgent({ runningKinds: ['shell'] });
    const heard: string[] = [];
    const agent = createIdleAgent({ send: async (text) => void heard.push(text) });
    const opened = createIdleConversation(agent);

    await sendToAgent({ ...dependencies, openConversations: { find: async () => opened } }, project.id, 'Fix the count.');

    assert.deepEqual({ heard, sent }, { heard: ['Fix the count.'], sent: [] });
  });

  it('asks to start the agent when only the shell of the project runs', async () => {
    const { dependencies, project, sent } = setUpAgent({ runningKinds: ['shell'] });

    await assert.rejects(sendToAgent(dependencies, project.id, 'Fix the count.'), new UserFacingError('errors.terminals.agentNotRunning'));

    assert.deepEqual(sent, []);
  });
});

function setUpAgent({ runningKinds, agentSessionId = 'ses_main' }: { runningKinds: string[]; agentSessionId?: string | null }) {
  const project = generateProject({ agentSessionId });
  const projects = createTestCollection<Project>(createTemporaryDirectory(), 'project');
  projects.insert(project);
  const running = runningKinds.map((kind) => buildSessionId(project.id, kind));
  const sent: unknown[] = [];
  const written: string[] = [];
  const dependencies = {
    projects,
    terminals: {
      isRunning: (sessionId: string) => running.includes(sessionId),
      write: (_sessionId: string, data: string) => written.push(data) > 0,
    },
    agentInbox: { send: async (projectId: string, message: unknown) => void sent.push({ projectId, message }) },
    openConversations: createClosedConversations(),
  };
  return { dependencies, project, sent, written };
}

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
    devaimFiles: { read: () => null },
    openConversations: createClosedConversations(),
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
  const createdSessions: Array<{ id: string; directory: string; model: SessionModel | null }> = [];
  const deletedSessions: string[] = [];
  const updatedProjects: Project[] = [];
  const events: string[] = [];
  const writtenFiles: Array<{ file: string; content: string }> = [];
  const runningSessions = new Map<string, Parameters<TerminalSessions['start']>[2]>();
  const activities: ProjectActivity[] = [];
  const dependencies = {
    ...createTestSkillFinder(directory, { bundledSkillNames: ['fresh-review'] }),
    settings: createTestSettings(directory, { repoPath: directory }),
    projects: createTestCollection<Project>(directory, 'project'),
    notifications: createTestCollection<AppNotification>(directory, 'notification'),
    desktopNotifier: { isWindowFocused: () => false, show: () => {} },
    notify: <Event extends keyof DevaimEvents>(event: Event, payload: DevaimEvents[Event]) => {
      if (event === 'projectActivityChanged') activities.push((payload as DevaimEvents['projectActivityChanged']).activity);
      if (event === 'projectUpdated') {
        const project = payload as Project;
        updatedProjects.push(project);
        events.push(`projectUpdated:${project.agentSessionId ?? 'null'}`);
      }
    },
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
      createSession: async (sessionDirectory: string, model: SessionModel | null) => {
        events.push('createSession');
        const id = `ses_created_${createdSessions.length + 1}`;
        createdSessions.push({ id, directory: sessionDirectory, model });
        return id;
      },
      deleteSession: async (sessionId: string) => {
        deletedSessions.push(sessionId);
      },
      updateSessionModel: async (sessionId: string) => {
        alignedSessionIds.push(sessionId);
        return null;
      },
    },
    claude: { readMcpServers: () => ({}), findExecutable: () => CLAUDE_EXECUTABLE, installerUrl: CLAUDE_INSTALLER_URL },
    localModels: { isRunning: async () => false },
    savedModelCatalog: createTestModelCatalogStore(),
    agentInstructions: { write: () => null },
    memoryFiles: { indexPath: () => path.join(directory, 'memories', 'MEMORY.md') },
    agentPluginUrls: ['file:///plugins/devaim-agent-events'],
    reviewPluginUrl: 'file:///plugins/devaim-activity',
    openConversations: createClosedConversations(),
    devaimFiles: {
      buildPath: (project: Project, file: string) => path.join(project.worktreePath, '.devaim', file),
      write: (_project: Project, file: string, content: string) => void writtenFiles.push({ file, content }),
      read: (_project: Project, file: string) => writtenFiles.findLast((written) => written.file === file)?.content ?? null,
    },
    agentInbox: { open: (projectId: string) => ({ DEVAIM_AGENT_INBOX: `/inboxes/${projectId}` }) },
    terminals: {
      isRunning: (sessionId: string) => runningSessions.has(sessionId),
      listRunning: (prefix: string) => [...runningSessions.keys()].filter((sessionId) => sessionId.startsWith(prefix)),
      attach: () => ({ launchId: 1, replay: '' }),
      start: (sessionId: string, launch: TerminalLaunch, handlers: Parameters<TerminalSessions['start']>[2]) => {
        events.push('terminalStart');
        runningSessions.set(sessionId, handlers);
        launches.push(launch);
        return { launchId: 1, replay: '' };
      },
    },
  } as unknown as TerminalDependencies;
  const endSession = (sessionId: string) => {
    const handlers = runningSessions.get(sessionId);
    runningSessions.delete(sessionId);
    handlers?.onExit(1, { exitCode: 0, isStoppedByDevaim: false });
  };
  return {
    ...{ dependencies, launches, alignedSessionIds, createdSessions, deletedSessions, updatedProjects, events, writtenFiles },
    ...{ activities, endSession },
  };
}

function setUpTerminalsOnNewDatabase() {
  const { dependencies } = setUpTerminals();
  const home = createTemporaryDirectory();
  const opencodeVariables = { XDG_CONFIG_HOME: home, DEVAIM_FAKE_OPENCODE_DATA: createTemporaryDirectory() };
  const terminals = createPtySessions();
  after(() => terminals.close());
  const outputs = new EventEmitter();
  Object.assign(dependencies, {
    opencode: createTestOpencode({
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
