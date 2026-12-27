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
  attempt('the projects', () => migrateOwnerModelIds(projects));
  attempt('the scheduled tasks', () => migrateOwnerModelIds(tasks));
  attempt('the global OpenCode config', () => migrateGlobalConfigModelIds(opencodeConfig));
}

function migrateOwnerModelIds(owners: ModelOwners): void {
  for (const { id, model } of owners.fetchAll()) {
    if (model && convertLegacyModelId(model) !== model) owners.update(id, { model: convertLegacyModelId(model) });
  }
}

function migrateGlobalConfigModelIds(opencodeConfig: Pick<OpencodeConfigTarget, 'readConfig' | 'writeConfig'>): void {
  const globalConfig = opencodeConfig.readConfig();
  const configChanges = globalConfig ? buildConfigModelChanges(globalConfig) : {};
  if (globalConfig && Object.keys(configChanges).length > 0) opencodeConfig.writeConfig({ ...globalConfig, ...configChanges });
}

// It runs before the window opens. So a file that cannot be read keeps its models, and the window opens and says why.
function attempt(owners: string, migrate: () => void): void {
  try {
    migrate();
  } catch (error) {
    console.warn(`Could not move the models of ${owners} to the providers of OpenCode 2:`, error);
  }
}
