import type { Collection } from '#main/shared/infrastructure/json-collection.ts';
import type { CoreSkill, ProjectType, SkillSync } from '#shared/contract';

export interface CoreSkillStore {
  fetchAll(): CoreSkill[];
  saveAddedSkills(projectType: ProjectType, skills: CoreSkill[]): void;
  saveDisabledSkillIds(projectType: ProjectType, skillIds: string[]): void;
}

export type SkillSyncRepository = Collection<SkillSync>;

export interface SyncedSkillFolders {
  buildSkillFilePath(skillId: string): string;
  has(skillId: string): boolean;
  replace(skillId: string, download: (directory: string) => Promise<void>): Promise<void>;
  remove(skillId: string): void;
}

export interface GithubFolderSource {
  fetchFolderCommit(request: { repo: string; ref: string; folder: string }): Promise<string>;
  downloadFolder(request: { repo: string; commit: string; folder: string; directory: string }): Promise<void>;
}

export interface BundledSkills {
  // Copies the skills shipped with the app to a folder whose path does not change from one launch to the next.
  copyShippedSkills(): void;
  findBundledSkillPath(skillName: string): string | null;
}

export interface PluginSkillFinder {
  findPluginSkillPath(skillName: string): string | null;
}
