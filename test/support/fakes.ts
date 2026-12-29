import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import type { ModelCatalogStore, SavedModelCatalog } from '#main/agents/application/ports.ts';
import { createTaskProcessRunner } from '#main/scheduling/infrastructure/task-process-runner.ts';
import { type SecretEncryption, createSettingsStore } from '#main/settings/infrastructure/settings-store.ts';
import type { ConfirmationRequest } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { FileDialogs } from '#main/shared/infrastructure/file-dialogs.ts';
import { type Collection, createJsonCollection } from '#main/shared/infrastructure/json-collection.ts';
import { type SystemGateway, createSystemGateway } from '#main/shared/infrastructure/system.ts';
import { createBundledSkills } from '#main/skills/infrastructure/bundled-skills.ts';
import { createCoreSkillStore } from '#main/skills/infrastructure/core-skill-store.ts';
import { createSyncedSkillFolders } from '#main/skills/infrastructure/synced-skill-folders.ts';
import type { Project, SettingsChanges } from '#shared/contract';
import { writeFakeProgram } from './fake-binaries.ts';
import { createTemporaryDirectory } from './temporary.ts';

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

// The dialogs of the files, which give the paths in turn, then null as when the user closes them.
export function createScriptedFileDialogs(paths: Array<string | null> = []) {
  const requests: unknown[] = [];
  const answer = (request: unknown) => {
    requests.push(request);
    return Promise.resolve(paths.shift() ?? null);
  };
  return { requests, chooseFile: answer, chooseDestination: answer } satisfies FileDialogs & { requests: unknown[] };
}

export function createTestSettings(directory: string, changes: SettingsChanges = {}) {
  const settings = createSettingsStore({
    platform: 'darwin',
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

// Keeps the last list of models in memory, as devaim does on disk.
export function createTestModelCatalogStore(saved: SavedModelCatalog | null = null): ModelCatalogStore {
  return {
    fetch: () => saved,
    save(catalog) {
      saved = catalog;
    },
    clear() {
      saved = null;
    },
  };
}

export function createTestSkillFinder(
  directory: string,
  {
    pluginSkillPaths = {},
    bundledAppPath = path.join(directory, 'bundled-app'),
    bundledSkillNames = [],
  }: { pluginSkillPaths?: Record<string, string>; bundledAppPath?: string; bundledSkillNames?: string[] } = {},
) {
  for (const skillName of bundledSkillNames) {
    const skillDirectory = path.join(bundledAppPath, 'skills', skillName);
    fs.mkdirSync(skillDirectory, { recursive: true });
    fs.writeFileSync(path.join(skillDirectory, 'SKILL.md'), `# ${skillName}`);
  }
  return {
    coreSkills: createCoreSkillStore({ filePath: () => path.join(directory, 'core-skills.json') }),
    syncedSkillFolders: createSyncedSkillFolders({ directory: () => path.join(directory, 'skills') }),
    bundledSkills: createBundledSkills({ appPath: () => bundledAppPath, copyDirectory: () => path.join(directory, 'shipped-skills') }),
    pluginSkills: { findPluginSkillPath: (skillName: string) => pluginSkillPaths[skillName] ?? null },
  };
}

export function createTestSystem(overrides: Partial<SystemGateway> = {}): SystemGateway {
  return { ...createSystemGateway(), ...overrides };
}

export function createRecordingTerminals() {
  const stoppedPrefixes: string[] = [];
  return {
    stoppedPrefixes,
    async stopWithPrefix(prefix: string): Promise<void> {
      stoppedPrefixes.push(prefix);
    },
  };
}

// No conversation is open. It keeps the projects whose agents devaim ends.
export function createClosedConversations() {
  const endedProjectIds: string[] = [];
  return {
    endedProjectIds,
    find: () => undefined,
    readActivity: () => null,
    async close(projectIds: string[]): Promise<void> {
      endedProjectIds.push(...projectIds);
    },
  };
}

export function createFakeProgramRunner(script: string) {
  const logDirectory = createTemporaryDirectory();
  const taskProcesses = createTaskProcessRunner({
    binaryPath: writeFakeProgram(script),
    logDirectory: () => logDirectory,
    environment: () => ({}),
    fetchLanguage: () => 'en',
  });
  after(() => taskProcesses.close());
  return taskProcesses;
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

// Tests reach no network: an image a test forgot to fake fails to download instead of reaching github.com.
export const refuseNetwork: typeof fetch = (input) => Promise.reject(new Error(`Tests reach no network: ${String(input)}`));
