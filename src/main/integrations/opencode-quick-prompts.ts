import fs from 'node:fs/promises';
import path from 'node:path';
import { type AgentConfigDependencies, buildProviderSelection } from '#main/agents/application/agent-config.ts';
import { describeModelList, limitClaudeModelEfforts } from '#main/agents/application/model-catalog.ts';
import type { PluginTool } from '#main/agents/application/ports.ts';
import { findModelInfo, parseModelCatalog } from '#main/agents/domain/model-catalog.ts';
import type { ProviderSelection } from '#main/agents/domain/opencode-config.ts';
import { buildSessionModel } from '#main/agents/domain/session-model.ts';
import type { PromptAgent } from '#main/quick-prompts/application/prompt-agent.ts';
import type { PromptToolCall } from '#main/quick-prompts/domain/prompt-tools.ts';
import type { ModelList } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { isModelTurnedOff } from '#shared/turned-off-models.ts';
import type { OpencodeDatabaseGate } from './opencode-database-gate.ts';
import { createOpencodeHarness } from './opencode-harness.ts';
import { createOpencodeHelperServer } from './opencode-helper-server.ts';
import { buildIsolatedPromptEnvironment, buildReadOnlyPromptConfig } from './opencode-prompt-config.ts';
import { fetchSettledModelList, startOpencodeServerSession } from './opencode-server.ts';

export function createOpencodeQuickPrompts({
  dependencies,
  root,
  plugin,
  databaseGate,
  serve,
}: {
  dependencies: Parameters<typeof buildProviderSelection>[0] & {
    opencode: Pick<AgentConfigDependencies['opencode'], 'binaryPath' | 'environment' | 'createSession' | 'deleteSession'>;
    claude: Pick<AgentConfigDependencies['claude'], 'fetchSupportedEfforts'>;
    system: Pick<AgentConfigDependencies['system'], 'homedir'>;
  };
  root: string;
  plugin: PluginTool;
  databaseGate: OpencodeDatabaseGate;
  serve(run: (call: PromptToolCall) => Promise<string>): Promise<{ environment: Record<string, string>; close(): void }>;
}): PromptAgent {
  const { opencode, system } = dependencies;
  const directory = path.join(root, 'sessions');
  const catalog = createOpencodeHelperServer({
    environment: () => opencode.environment(),
    fetchInitialConfigContent: async () => promptConfig(await buildProviderSelection(dependencies), null),
    async start(env) {
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      return startOpencodeServerSession({
        binaryPath: opencode.binaryPath,
        cwd: directory,
        databaseGate,
        inheritedEnvironment: isolatedEnvironment(),
        env,
      });
    },
  });
  return { start, removeSession, cancelQueuedQuestion, listModels, close: catalog.close };

  function isolatedEnvironment(): NodeJS.ProcessEnv {
    return buildIsolatedPromptEnvironment({
      directory: root,
      homedir: system.homedir,
      environment: opencode.environment(),
      inherited: process.env,
    });
  }

  async function listModels(): Promise<ModelList> {
    catalog.refresh();
    try {
      return await loadModels(await buildProviderSelection(dependencies));
    } catch (error) {
      console.warn('OpenCode did not list its Quick prompts models:', error);
      return describeModelList(null, dependencies.settings.fetch());
    }
  }

  async function loadModels(providers: ProviderSelection): Promise<ModelList> {
    const models = parseModelCatalog(await catalog.use(fetchSettledModelList, promptConfig(providers, null)));
    const withEfforts = await limitClaudeModelEfforts(models, dependencies.claude);
    return describeModelList(withEfforts, dependencies.settings.fetch());
  }

  function promptConfig(providers: ProviderSelection, model: string | null): string {
    return buildReadOnlyPromptConfig(plugin.pluginUrl, plugin.instructionsPath, providers, model);
  }

  async function start(
    { sessionId, settings, runTool }: Parameters<PromptAgent['start']>[0],
    handlers: Parameters<PromptAgent['start']>[1],
  ) {
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    if (sessionId) await clearQueuedQuestions(sessionId);
    const providers = await buildProviderSelection(dependencies);
    const model = settings.model ? await selectPromptModel(settings.model, settings.variant, providers) : null;
    const broker = await serve(runTool);
    let current = sessionId;
    try {
      current ??= await opencode.createSession(directory, model);
      const sessionEnvironment = { ...broker.environment, DEVAIM_PROMPT_SESSION: current };
      const harness = createOpencodeHarness({
        binaryPath: opencode.binaryPath,
        environment: () => sessionEnvironment,
        databaseGate,
        inheritedEnvironment: isolatedEnvironment(),
      });
      const agent = await harness.start(
        {
          directory,
          sessionId: current,
          configContent: promptConfig(providers, settings.model),
          selectModel: model ?? 'default',
        },
        {
          ...handlers,
          onEnd() {
            broker.close();
            handlers.onEnd();
          },
        },
      );
      return { sessionId: current, agent: { ...agent, close } };

      async function close(): Promise<void> {
        broker.close();
        await agent.close();
      }
    } catch (error) {
      broker.close();
      if (!sessionId && current) await removeSession(current).catch(() => {});
      throw error;
    }
  }

  async function selectPromptModel(model: string, variant: string | null, providers: ProviderSelection) {
    const listed = await loadModels(providers);
    if (isModelTurnedOff(model, listed)) throw new UserFacingError('errors.agents.modelOff', { model });
    if (!findModelInfo(listed.models, model)) throw new UserFacingError('errors.agents.modelUnavailable', { model });
    // A provider can retire an effort after the prompt was saved. The session then uses the model's default.
    return buildSessionModel({ model, variant }, listed.models);
  }

  function removeSession(id: string): Promise<void> {
    return opencode.deleteSession(id);
  }

  async function cancelQueuedQuestion(sessionID: string, inboxID: string): Promise<void> {
    try {
      await catalog.use((api) => api.session.inbox.cancel({ sessionID, inboxID }));
    } catch (error) {
      if (!(error instanceof UserFacingError && error.text.key === 'errors.agents.conversationGone')) throw error;
    }
  }

  // An app exit can leave a question queued. Never give it the next turn's context.
  async function clearQueuedQuestions(sessionID: string): Promise<void> {
    await catalog.use(async ({ session: { inbox } }) => {
      const queued = await inbox.list({ sessionID });
      if (queued.length === 0) return;
      await Promise.all(queued.map(({ id: inboxID }) => inbox.cancel({ sessionID, inboxID })));
      const remaining = await inbox.list({ sessionID });
      if (remaining.length > 0) throw new UserFacingError('errors.quickPrompts.inboxNotEmpty');
    });
  }
}
