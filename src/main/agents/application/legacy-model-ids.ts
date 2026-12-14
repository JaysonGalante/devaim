import type { OpencodeConfigTarget } from '#main/migration/application/import-settings.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import { buildConfigModelChanges, convertLegacyModelId } from '../domain/legacy-model-ids.ts';

export interface ModelOwners {
  fetchAll(): Array<{ id: string; model: string | null }>;
  update(id: string, changes: { model: string }): unknown;
}

export function migrateLegacyModelIds({
  settings,
  projects,
  tasks,
  opencodeConfig,
}: {
  settings: SettingsStore;
  projects: ModelOwners;
  tasks: ModelOwners;
  opencodeConfig: Pick<OpencodeConfigTarget, 'readConfig' | 'writeConfig'>;
}): void {
  const { defaultModel } = settings.fetch();
  if (defaultModel && convertLegacyModelId(defaultModel) !== defaultModel)
    settings.update({ defaultModel: convertLegacyModelId(defaultModel) });
  for (const owners of [projects, tasks]) {
    for (const { id, model } of owners.fetchAll()) {
      if (model && convertLegacyModelId(model) !== model) owners.update(id, { model: convertLegacyModelId(model) });
    }
  }
  migrateGlobalConfigModelIds(opencodeConfig);
}

function migrateGlobalConfigModelIds(opencodeConfig: Pick<OpencodeConfigTarget, 'readConfig' | 'writeConfig'>): void {
  try {
    const globalConfig = opencodeConfig.readConfig();
    const configChanges = globalConfig ? buildConfigModelChanges(globalConfig) : {};
    if (globalConfig && Object.keys(configChanges).length > 0) opencodeConfig.writeConfig({ ...globalConfig, ...configChanges });
  } catch (error) {
    console.warn(`Could not move the models of the global OpenCode config to the providers of OpenCode 2: ${(error as Error).message}`);
  }
}
