import assert from 'node:assert/strict';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createOpencodeDatabaseGate } from '#main/integrations/opencode-database-gate.ts';
import { createOpencodeHarness } from '#main/integrations/opencode-harness.ts';
import type { Conversation, ConversationChange, ModelInfo, Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { EMPTY_CONVERSATION, applyConversationChange } from '#shared/conversation-changes.ts';
import { FAKE_OPENCODE } from '#test-support/fake-binaries.ts';
import { createTestCollection, createTestModelCatalogStore, createTestSettings, createTestSystem } from '#test-support/fakes.ts';
import { generateModelInfo } from '#test-support/generators/model-list.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { buildHomeVariables } from '#test-support/opencode-api-spec.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createTestOpencode } from '#test-support/test-opencode.ts';
import { waitUntil } from '#test-support/wait-until.ts';
import { type ConversationDependencies, openConversation } from './open-conversation.ts';
import { createOpenConversations } from './open-conversations.ts';
import type { AgentHandlers, AgentLaunch } from './ports.ts';

const BRIEF_PROMPT = 'Read .devaim/brief.md and follow it.';
const OPUS = generateModelInfo({ id: 'anthropic/claude-opus-5-5', providerId: 'anthropic', variants: ['high'] });
const TEST_OPTIONS = { timeout: 30_000 };

describe('openConversation', () => {
  it('starts the agent of a new project on its worktree and its model, and gives it the brief', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, updates, listener } = setUp({ model: OPUS.id, variant: 'high' });

    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();

    const { agentSessionId } = dependencies.projects.fetch(project.id);
    const session = await readSession(dependencies, agentSessionId);
    const [launch] = launches;
    const config = JSON.parse(launch?.configContent ?? '{}') as { model: string; policies: unknown[]; plugins?: string[] };
    assert.deepEqual(summarize(listener.conversation()), [BRIEF_PROMPT, 'Done.']);
    assert.deepEqual(
      { launchCount: launches.length, directory: launch?.directory, isSessionSaved: launch?.sessionId === agentSessionId },
      { launchCount: 1, directory: project.worktreePath, isSessionSaved: true },
    );
    assert.deepEqual(
      { session, configModel: config.model, isLocked: config.policies.length === 2, plugins: config.plugins },
      {
        session: { providerID: 'anthropic', id: 'claude-opus-5-5', variant: 'high' },
        configModel: 'anthropic/claude-opus-5-5#high',
        isLocked: true,
        plugins: undefined,
      },
    );
    assert.deepEqual(updates, [agentSessionId]);
  });

  it('gives what was said before to an agent that starts again, and sends it nothing', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, listener } = setUp();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    await dependencies.openConversations.close([project.id]);
    const changeCount = listener.countChanges();

    const second = await openConversation(dependencies, project.id);

    assert.deepEqual(summarize(second), [BRIEF_PROMPT, 'Done.']);
    assert.deepEqual(
      {
        launchCount: launches.length,
        isSameSession: launches[0]?.sessionId === launches[1]?.sessionId,
        changeCount: listener.countChanges(),
      },
      { launchCount: 2, isSameSession: true, changeCount },
    );
  });

  it('gives the conversation as it is now while the agent runs, without another agent', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, listener } = setUp();
    await Promise.all([openConversation(dependencies, project.id), openConversation(dependencies, project.id)]);
    await listener.waitForAnswer();

    const later = await openConversation(dependencies, project.id);

    assert.deepEqual({ later: summarize(later), launchCount: launches.length }, { later: [BRIEF_PROMPT, 'Done.'], launchCount: 1 });
  });

  it('forgets the session of an agent that could not start, so that the next one gets the brief', TEST_OPTIONS, async () => {
    const { dependencies, project, variables, updates, deletedSessions, listener } = setUp();
    variables.DEVAIM_FAKE_OPENCODE_FAILING_ROUTE = 'GET /api/event';

    await assert.rejects(() => openConversation(dependencies, project.id));
    const saved = dependencies.projects.fetch(project.id).agentSessionId;
    delete variables.DEVAIM_FAKE_OPENCODE_FAILING_ROUTE;
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();

    const [firstSession, , secondSession] = updates;
    assert.deepEqual(
      { saved, updates, deletedSessions, conversation: summarize(listener.conversation()) },
      { saved: null, updates: [firstSession, null, secondSession], deletedSessions: [firstSession], conversation: [BRIEF_PROMPT, 'Done.'] },
    );
    assert.notEqual(secondSession, firstSession);
  });

  it('leaves no agent running that did not get the brief', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, countRunning, refuseMessages } = setUp();
    refuseMessages();

    const act = () => openConversation(dependencies, project.id);

    await assert.rejects(act, { message: 'The agent refused the message.' });
    assert.deepEqual(
      { launchCount: launches.length, running: countRunning(), agentSessionId: dependencies.projects.fetch(project.id).agentSessionId },
      { launchCount: 1, running: 0, agentSessionId: null },
    );
  });

  itParam(
    'starts no agent in the folder that a project left while devaim prepared ${value.title}',
    [
      { title: 'its first agent', hasSession: false },
      { title: 'its next agent', hasSession: true },
    ],
    async ({ hasSession }) => {
      const { dependencies, project, launches, deletedSessions, runDuring } = setUp();
      const sessionId = hasSession ? await dependencies.opencode.createSession(project.worktreePath, null) : null;
      dependencies.projects.update(project.id, { agentSessionId: sessionId });
      runDuring(hasSession ? 'updateSessionModel' : 'createSession', () => {
        dependencies.projects.update(project.id, { worktreePath: createTemporaryDirectory() });
      });

      const act = () => openConversation(dependencies, project.id);

      await assert.rejects(act, { message: `Project ${project.id} moved while its agent was starting.` });
      assert.deepEqual(
        { launches, agentSessionId: dependencies.projects.fetch(project.id).agentSessionId, deletedCount: deletedSessions.length },
        { launches: [], agentSessionId: sessionId, deletedCount: hasSession ? 0 : 1 },
      );
    },
    TEST_OPTIONS,
  );

  it('leaves the session that a project got meanwhile, and deletes its own', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, deletedSessions, runDuring } = setUp();
    runDuring('createSession', () => void dependencies.projects.update(project.id, { agentSessionId: 'ses_other' }));

    const act = () => openConversation(dependencies, project.id);

    await assert.rejects(act, { message: `Project ${project.id} already has an agent session.` });
    assert.deepEqual(
      { launches, agentSessionId: dependencies.projects.fetch(project.id).agentSessionId, deletedCount: deletedSessions.length },
      { launches: [], agentSessionId: 'ses_other', deletedCount: 1 },
    );
  });

  it('deletes the session of a project that the user deleted meanwhile', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, deletedSessions, runDuring } = setUp();
    runDuring('createSession', () => dependencies.projects.remove(project.id));

    await assert.rejects(() => openConversation(dependencies, project.id));

    assert.deepEqual({ launches, deletedCount: deletedSessions.length }, { launches: [], deletedCount: 1 });
  });

  it('starts no agent on a model that is not there, and creates no session', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, updates } = setUp({ model: 'anthropic/claude-gone' });

    const act = () => openConversation(dependencies, project.id);

    await assert.rejects(act, new UserFacingError('errors.agents.modelUnavailable', { model: 'anthropic/claude-gone' }));
    assert.deepEqual({ launches, updates }, { launches: [], updates: [] });
  });

  it('tells that the agent ended by itself, and starts it again at the next opening', TEST_OPTIONS, async () => {
    const { dependencies, project, launches, listener, variables } = setUp();
    await openConversation(dependencies, project.id);
    await listener.waitForAnswer();
    await dependencies.openConversations.close([project.id]);
    const { agentSessionId } = dependencies.projects.fetch(project.id);
    variables.DEVAIM_FAKE_OPENCODE_CRASHING_ROUTE = `POST /api/session/${agentSessionId}/prompt`;
    const { agent } = await openAgent(dependencies, project.id);

    await assert.rejects(() => agent.send('Say hello.'));
    await waitUntil('devaim hears of the end', () => listener.ended.length > 0);
    const again = await openConversation(dependencies, project.id);

    assert.deepEqual(
      { ended: listener.ended, launchCount: launches.length, again: summarize(again) },
      { ended: [project.id], launchCount: 3, again: [BRIEF_PROMPT, 'Done.'] },
    );
  });
});

describe('createOpenConversations', () => {
  it('waits for an agent about to start, then ends it', TEST_OPTIONS, async () => {
    const { dependencies, project, countRunning } = setUp();
    const opening = openConversation(dependencies, project.id);

    await dependencies.openConversations.close([project.id]);

    await opening;
    assert.equal(countRunning(), 0);
  });

  it('waits for an agent that is ending when devaim quits', TEST_OPTIONS, async () => {
    const { dependencies, project, countRunning } = setUp();
    await openConversation(dependencies, project.id);
    void dependencies.openConversations.close([project.id]);

    await dependencies.openConversations.closeAll();

    assert.equal(countRunning(), 0);
  });

  it('ends every agent when devaim quits, and starts no other one', TEST_OPTIONS, async () => {
    const { dependencies, project, countRunning } = setUp();
    const other = generateProject({ worktreePath: createTemporaryDirectory() });
    dependencies.projects.insert(other);
    await Promise.all([openConversation(dependencies, project.id), openConversation(dependencies, other.id)]);
    const runningBefore = countRunning();

    await dependencies.openConversations.closeAll();

    assert.deepEqual({ runningBefore, running: countRunning() }, { runningBefore: 2, running: 0 });
    await assert.rejects(() => openConversation(dependencies, project.id), {
      message: `devaim is quitting: the agent of ${project.id} does not start.`,
    });
  });
});

function setUp(overrides: Partial<Project> = {}, models: ModelInfo[] = [OPUS]) {
  const home = createTemporaryDirectory();
  const project = generateProject({ worktreePath: createTemporaryDirectory(), ...overrides });
  const projects = createTestCollection<Project>(home, 'project');
  projects.insert(project);
  const variables: Record<string, string> = buildHomeVariables(home);
  const environment = () => variables;
  const deletedSessions: string[] = [];
  const updates: Array<string | null> = [];
  const launches: AgentLaunch[] = [];
  let runningCount = 0;
  let areMessagesRefused = false;
  const opencode = createTestOpencode({ homedir: home, environment });
  const harness = createOpencodeHarness({ binaryPath: FAKE_OPENCODE, environment, databaseGate: createOpencodeDatabaseGate() });
  const listener = createListener();
  const dependencies = {
    projects,
    settings: createTestSettings(home),
    opencode: {
      ...opencode,
      listModels: async () => models,
      async deleteSession(sessionId: string) {
        deletedSessions.push(sessionId);
        await opencode.deleteSession(sessionId);
      },
    },
    claude: { readMcpServers: () => ({}) },
    localModels: { isRunning: async () => false },
    savedModelCatalog: createTestModelCatalogStore(),
    agentInstructions: { write: () => null },
    memoryFiles: { indexPath: () => path.join(home, 'MEMORY.md') },
    system: createTestSystem({ isCommandInstalled: () => false }),
    // Those of the agent in its terminal, which this one must not get.
    agentPluginUrls: ['file:///plugins/devaim-agent-events'],
    harness: {
      async start(launch: AgentLaunch, handlers: AgentHandlers) {
        launches.push(launch);
        const agent = await harness.start(launch, handlers);
        runningCount += 1;
        return {
          ...agent,
          async send(text: string) {
            if (areMessagesRefused) throw new Error('The agent refused the message.');
            await agent.send(text);
          },
          async close() {
            await agent.close();
            runningCount -= 1;
          },
        };
      },
    },
    openConversations: createOpenConversations(),
    conversationListener: listener,
    notify: (_event: string, { agentSessionId }: Project) => void updates.push(agentSessionId),
  } as unknown as ConversationDependencies;
  after(() => dependencies.openConversations.closeAll());
  // Runs something else just before devaim makes this call to OpenCode.
  const runDuring = (call: 'createSession' | 'updateSessionModel', run: () => void) => {
    const makeCall = dependencies.opencode[call] as (...args: unknown[]) => Promise<unknown>;
    Object.assign(dependencies.opencode, {
      [call]: async (...args: unknown[]) => {
        run();
        return makeCall(...args);
      },
    });
  };
  return {
    dependencies,
    project,
    variables,
    launches,
    updates,
    deletedSessions,
    listener,
    runDuring,
    countRunning: () => runningCount,
    refuseMessages: () => void (areMessagesRefused = true),
  };
}

// Follows the conversation of a new project from its changes alone.
function createListener() {
  const ended: string[] = [];
  let conversation = EMPTY_CONVERSATION;
  let changeCount = 0;
  return {
    ended,
    conversation: () => conversation,
    countChanges: () => changeCount,
    waitForAnswer: () => waitUntil('the agent answers', () => conversation.entries.length === 2 && !conversation.isWorking),
    onChange(_projectId: string, change: ConversationChange) {
      conversation = applyConversationChange(conversation, change);
      changeCount += 1;
    },
    onEnd: (projectId: string) => void ended.push(projectId),
  };
}

// The agent of a conversation that is open, or about to be.
async function openAgent(dependencies: ConversationDependencies, projectId: string) {
  await openConversation(dependencies, projectId);
  return dependencies.openConversations.open(projectId, () => Promise.reject(new Error('The conversation is open.')));
}

async function readSession(dependencies: ConversationDependencies, sessionId: string | null): Promise<unknown> {
  let model: unknown;
  await dependencies.opencode.updateSessionModel(sessionId ?? '', (current) => {
    model = current;
    return null;
  });
  return model;
}

function summarize({ entries }: Conversation): string[] {
  return entries.map((entry) => {
    if (entry.kind === 'user-message') return entry.text;
    if (entry.kind !== 'agent-step') return entry.kind;
    return entry.parts.map((part) => (part.kind === 'text' ? part.text : part.kind)).join(' ');
  });
}
