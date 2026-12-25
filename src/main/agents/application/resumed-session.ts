import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { ModelInfo, Project } from '#shared/contract';
import { buildResumedSessionModel } from '../domain/session-model.ts';
import { fetchLastModels } from './model-catalog.ts';
import type { ClaudeCodeGateway, LocalModelGateway, ModelCatalogStore, OpencodeGateway } from './ports.ts';

const SESSION_MODEL_TIMEOUT_MS = 10_000;

interface ResumeDependencies {
  settings: Pick<SettingsStore, 'fetch' | 'fetchProviderKeys'>;
  opencode: Pick<OpencodeGateway, 'listModels' | 'updateSessionModel'>;
  localModels: Pick<LocalModelGateway, 'baseUrl' | 'isRunning' | 'listModels'>;
  claude?: Pick<ClaudeCodeGateway, 'fetchSupportedEfforts'>;
  savedModelCatalog: ModelCatalogStore;
}

export async function alignResumedSessionModel(
  dependencies: ResumeDependencies,
  project: Project,
  models?: ModelInfo[] | null,
): Promise<void> {
  const { agentSessionId } = project;
  if (!agentSessionId) return;
  const catalog = models ? Promise.resolve(models) : fetchLastModels(dependencies).catch(() => []);
  const alignment = catalog.then((resolvedModels) =>
    dependencies.opencode.updateSessionModel(agentSessionId, (current) => buildResumedSessionModel(current, project, resolvedModels)),
  );
  const timeout = new Promise<never>((_, reject) => {
    setTimeout(
      () => reject(new Error(`OpenCode did not answer within ${SESSION_MODEL_TIMEOUT_MS / 1000} seconds.`)),
      SESSION_MODEL_TIMEOUT_MS,
    ).unref();
  });
  try {
    await Promise.race([alignment, timeout]);
  } catch (error) {
    console.warn(`Could not give the session of ${project.id} the model of its project: ${(error as Error).message}`);
  }
}
