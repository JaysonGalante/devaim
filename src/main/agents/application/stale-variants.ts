import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { ModelInfo, Settings } from '#shared/contract';
import { isVariantOffered } from '../domain/model-catalog.ts';
import { fetchModelCatalog } from './model-catalog.ts';
import type { ClaudeCodeGateway, LocalModelGateway, ModelCatalogStore, OpencodeGateway } from './ports.ts';

interface VariantOwner {
  id: string;
  model: string | null;
  variant: string | null;
}

interface VariantOwners<Owner extends VariantOwner> {
  fetchAll(): Owner[];
  update(id: string, changes: { variant: null }): Owner;
}

export async function clearStaleVariants<Project extends VariantOwner, Task extends VariantOwner>({
  settings,
  projects,
  tasks,
  opencode,
  localModels,
  claude,
  savedModelCatalog,
}: {
  settings: SettingsStore;
  projects: VariantOwners<Project>;
  tasks: VariantOwners<Task>;
  opencode: Pick<OpencodeGateway, 'listModels'>;
  localModels: Pick<LocalModelGateway, 'baseUrl' | 'isRunning' | 'listModels'>;
  claude?: Pick<ClaudeCodeGateway, 'fetchSupportedEfforts'>;
  savedModelCatalog: ModelCatalogStore;
}): Promise<{ settings: Settings | null; projects: Project[]; tasks: Task[] }> {
  const models = await fetchModelCatalog({ settings, opencode, localModels, claude, savedModelCatalog }, { refresh: false });
  return clearStaleVariantsFromCatalog({ settings, projects, tasks }, models);
}

export function clearStaleVariantsFromCatalog<Project extends VariantOwner, Task extends VariantOwner>(
  {
    settings,
    projects,
    tasks,
  }: {
    settings: Pick<SettingsStore, 'fetch' | 'update'>;
    projects: VariantOwners<Project>;
    tasks: VariantOwners<Task>;
  },
  models: ModelInfo[],
): { settings: Settings | null; projects: Project[]; tasks: Task[] } {
  const { defaultModel, defaultVariant } = settings.fetch();
  const isDefaultVariantStale = Boolean(defaultModel) && !isVariantOffered(models, defaultModel ?? '', defaultVariant);
  return {
    settings: isDefaultVariantStale ? settings.update({ defaultVariant: null }) : null,
    projects: clearStaleOwnerVariants('the projects', projects, models),
    tasks: clearStaleOwnerVariants('the scheduled tasks', tasks, models),
  };
}

export function clearQuickPromptDefaultVariant(settings: Pick<SettingsStore, 'fetch' | 'update'>, models: ModelInfo[]): Settings | null {
  const { quickPromptAgent } = settings.fetch();
  if (!quickPromptAgent?.model || isVariantOffered(models, quickPromptAgent.model, quickPromptAgent.variant)) return null;
  return settings.update({ quickPromptAgent: { ...quickPromptAgent, variant: null } });
}

// The models are listed for the window even when the file of some owners cannot be read. The screen that needs it says why.
function clearStaleOwnerVariants<Owner extends VariantOwner>(label: string, owners: VariantOwners<Owner>, models: ModelInfo[]): Owner[] {
  try {
    return owners
      .fetchAll()
      .filter(({ model, variant }) => model && !isVariantOffered(models, model, variant))
      .map(({ id }) => owners.update(id, { variant: null }));
  } catch (error) {
    console.warn(`Could not check the efforts of ${label} against the models of OpenCode:`, error);
    return [];
  }
}
