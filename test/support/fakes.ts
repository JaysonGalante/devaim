import path from 'node:path';
import type { Project } from '../../src/shared/contract/projects.ts';
import type { SettingsChanges } from '../../src/shared/contract/settings.ts';
import { type SecretEncryption, createSettingsStore } from '../../src/main/settings/infrastructure/settings-store.ts';
import { type Collection, createJsonCollection } from '../../src/main/shared/infrastructure/json-collection.ts';
import type { ConfirmationRequest } from '../../src/main/shared/infrastructure/confirmation-dialog.ts';
import { type SystemGateway, createSystemGateway } from '../../src/main/shared/infrastructure/system.ts';

export const REVERSIBLE_ENCRYPTION: SecretEncryption = {
  isAvailable: () => true,
  encrypt: (value) => Buffer.from(value).toString('base64'),
  decrypt: (encrypted) => Buffer.from(encrypted, 'base64').toString(),
};

export function createScriptedConfirmation(answers: boolean[] = []) {
  const requests: ConfirmationRequest[] = [];
  return {
    requests,
    async confirm(request: ConfirmationRequest): Promise<boolean> {
      requests.push(request);
      return answers.shift() ?? true;
    },
  };
}

export function createTestSettings(directory: string, changes: SettingsChanges = {}) {
  const settings = createSettingsStore({
    filePath: () => path.join(directory, 'settings.json'),
    environment: { homedir: directory, locale: 'en-US', variables: {} },
    encryption: REVERSIBLE_ENCRYPTION,
  });
  settings.update(changes);
  return settings;
}

export function createTestCollection<Item extends { id: string }>(directory: string, itemLabel: string): Collection<Item> {
  return createJsonCollection<Item>({ filePath: () => path.join(directory, `${itemLabel}s.json`), itemLabel, insertPosition: 'first' });
}

export function createTestSystem(overrides: Partial<SystemGateway> = {}): SystemGateway {
  return { ...createSystemGateway(), ...overrides };
}

export function createRecordingTerminals() {
  const stoppedPrefixes: string[] = [];
  return {
    stoppedPrefixes,
    stopWithPrefix(prefix: string): void {
      stoppedPrefixes.push(prefix);
    },
  };
}

export function createRecordingWatcher() {
  const watchedProjectIds = new Set<string>();
  return {
    watchedProjectIds,
    watch(project: Project): void {
      watchedProjectIds.add(project.id);
    },
    unwatch(projectId: string): void {
      watchedProjectIds.delete(projectId);
    },
    unwatchAll(): void {
      watchedProjectIds.clear();
    },
  };
}
