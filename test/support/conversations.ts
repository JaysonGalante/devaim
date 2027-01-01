import path from 'node:path';
import { after } from 'node:test';
import type { SessionModel } from '#main/agents/domain/session-model.ts';
import { createFeaturePlanInstructionsFile } from '#main/agents/infrastructure/agent-instructions-file.ts';
import type { ConversationDependencies } from '#main/conversations/application/open-conversation.ts';
import { createOpenConversations } from '#main/conversations/application/open-conversations.ts';
import type { AgentHandlers, AgentLaunch } from '#main/conversations/application/ports.ts';
import type { AgentMessage } from '#main/conversations/domain/agent-message.ts';
import { createOpencodeDatabaseGate } from '#main/integrations/opencode-database-gate.ts';
import { createOpencodeHarness } from '#main/integrations/opencode-harness.ts';
import type { Conversation, EndedTurn, ModelInfo, NumberedChange, PermissionAnswer, Project } from '#shared/contract';
import { EMPTY_CONVERSATION, applyConversationChange } from '#shared/conversation-changes.ts';
import type { Text } from '#shared/i18n/text.ts';
import { FAKE_OPENCODE } from './fake-binaries.ts';
import { createTestCollection, createTestModelCatalogStore, createTestSettings, createTestSystem } from './fakes.ts';
import { generateModelInfo } from './generators/model-list.ts';
import { generateProject } from './generators/project.ts';
import { buildHomeVariables } from './opencode-api-spec.ts';
import { createTemporaryDirectory } from './temporary.ts';
import { createTestOpencode } from './test-opencode.ts';
import { waitUntil } from './wait-until.ts';

export const OPUS = generateModelInfo({ id: 'anthropic/claude-opus-5-5', providerId: 'anthropic', variants: ['high'] });

// Projects whose agents run in the fake OpenCode, with what a test needs to see of them.
export function setUpConversations(overrides: Partial<Project> = {}, models: ModelInfo[] = [OPUS]) {
  const home = createTemporaryDirectory();
  const project = generateProject({ worktreePath: createTemporaryDirectory(), ...overrides });
  const projects = createTestCollection<Project>(home, 'project');
  projects.insert(project);
  const variables: Record<string, string> = buildHomeVariables(home);
  const environment = () => variables;
  const featureInstructionsDirectory = path.join(home, 'feature-plan-instructions');
  const deletedSessions: string[] = [];
  const updates: Array<string | null> = [];
  const launches: AgentLaunch[] = [];
  const permissionAnswers: PermissionAnswer[] = [];
  const switchedModels: string[] = [];
  let runningCount = 0;
  let areMessagesRefused = false;
  let stopCount = 0;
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
    featurePlanInstructions: createFeaturePlanInstructionsFile(() => featureInstructionsDirectory),
    todoTool: { pluginUrl: 'file:///plugins/devaim-todo', instructionsPath: '/plugins/devaim-todo/instructions.md' },
    memoryFiles: { indexPath: () => path.join(home, 'MEMORY.md') },
    system: createTestSystem({ isCommandInstalled: () => false }),
    harness: {
      async start(launch: AgentLaunch, handlers: AgentHandlers) {
        launches.push(launch);
        const agent = await harness.start(launch, handlers);
        runningCount += 1;
        return {
          ...agent,
          async send(message: AgentMessage, beforeSend?: () => void) {
            if (areMessagesRefused) throw new Error('The agent refused the message.');
            await agent.send(message, beforeSend);
          },
          async stop() {
            stopCount += 1;
            await agent.stop();
          },
          async switchModel(model: SessionModel) {
            switchedModels.push(`${model.id}#${model.variant}`);
            await agent.switchModel(model);
          },
          async answerPermission(requestId: string, answer: PermissionAnswer) {
            permissionAnswers.push(answer);
            await agent.answerPermission(requestId, answer);
          },
          async close() {
            await agent.close();
            runningCount -= 1;
          },
        };
      },
    },
    openConversations: createOpenConversations(listener),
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
    permissionAnswers,
    switchedModels,
    updates,
    deletedSessions,
    listener,
    featureInstructionsDirectory,
    runDuring,
    countRunning: () => runningCount,
    countStops: () => stopCount,
    refuseMessages: () => void (areMessagesRefused = true),
    acceptMessages: () => void (areMessagesRefused = false),
  };
}

// Follows the conversation of a new project from its changes alone.
function createListener() {
  const ended: string[] = [];
  const changeNumbers: number[] = [];
  const turns: { outcome: EndedTurn['outcome']; reason: Text | string }[] = [];
  const directories: string[] = [];
  let conversation = EMPTY_CONVERSATION;
  let activityCount = 0;
  return {
    ended,
    conversation: () => conversation,
    changeNumbers,
    turns,
    directories,
    countActivityChanges: () => activityCount,
    waitForAnswer: () => waitUntil('the agent answers', () => conversation.entries.length === 2 && !conversation.isWorking),
    onChange(_projectId: string, { change, changeNumber }: NumberedChange) {
      conversation = applyConversationChange(conversation, change);
      changeNumbers.push(changeNumber);
    },
    onActivityChange: () => void (activityCount += 1),
    onTurnEnd: (_projectId: string, { outcome }: EndedTurn, reason: Text | string) => void turns.push({ outcome, reason }),
    onMove: (_projectId: string, directory: string) => void directories.push(directory),
    onEnd: (projectId: string) => void ended.push(projectId),
  };
}

// What the user and the agent said, one line for each entry.
export function summarizeEntries({ entries }: Conversation): string[] {
  return entries.map((entry) => {
    if (entry.kind === 'user-message') return entry.text;
    if (entry.kind !== 'agent-step') return entry.kind;
    return entry.parts.map((part) => (part.kind === 'text' ? part.text : part.kind)).join(' ');
  });
}
