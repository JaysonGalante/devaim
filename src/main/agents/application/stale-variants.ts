import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { ModelInfo, Settings } from '#shared/contract';
import { isVariantOffered } from '../domain/model-catalog.ts';
import { fetchModelCatalog } from './agent-services.ts';
import type { LocalModelGateway, OpencodeGateway } from './ports.ts';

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
}: {
  settings: SettingsStore;
  projects: VariantOwners<Project>;
  tasks: VariantOwners<Task>;
  opencode: Pick<OpencodeGateway, 'listModels'>;
  localModels: Pick<LocalModelGateway, 'baseUrl' | 'isRunning' | 'listModels'>;
}): Promise<{ settings: Settings | null; projects: Project[]; tasks: Task[] }> {
  const models = await fetchModelCatalog({ settings, opencode, localModels }, { refresh: false });
  const { defaultModel, defaultVariant } = settings.fetch();
  const isDefaultVariantStale = Boolean(defaultModel) && !isVariantOffered(models, defaultModel ?? '', defaultVariant);
  return {
    settings: isDefaultVariantStale ? settings.update({ defaultVariant: null }) : null,
    projects: clearStaleOwnerVariants(projects, models),
    tasks: clearStaleOwnerVariants(tasks, models),
  };
}

function clearStaleOwnerVariants<Owner extends VariantOwner>(owners: VariantOwners<Owner>, models: ModelInfo[]): Owner[] {
  return owners
    .fetchAll()
    .filter(({ model, variant }) => model && !isVariantOffered(models, model, variant))
    .map(({ id }) => owners.update(id, { variant: null }));
}
