import path from 'node:path';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { CoreSkill, Project, SkillUsage } from '#shared/contract';
import { SKILL_FILE_NAME } from '../domain/core-skills.ts';
import type { BundledSkills, CoreSkillStore, PluginSkillFinder, SyncedSkillFolders } from './ports.ts';

export interface SkillFinderDependencies {
  coreSkills: CoreSkillStore;
  syncedSkillFolders: SyncedSkillFolders;
  bundledSkills: BundledSkills;
  pluginSkills: PluginSkillFinder;
  system: SystemGateway;
}

export interface SkillLocation {
  skill: CoreSkill;
  skillPath: string | null;
}

export function findProjectSkills(
  dependencies: SkillFinderDependencies,
  project: Pick<Project, 'type' | 'worktreePath'>,
  usage: SkillUsage,
): SkillLocation[] {
  const skills = dependencies.coreSkills
    .fetchAll()
    .filter((skill) => skill.projectType === project.type && skill.usage === usage && skill.isEnabled);
  return locateSkills(dependencies, skills, project.worktreePath);
}

export function locateSkills(dependencies: SkillFinderDependencies, skills: CoreSkill[], repositoryPath: string): SkillLocation[] {
  return skills.map((skill) => ({ skill, skillPath: findSkillPath(dependencies, skill, repositoryPath) }));
}

function findSkillPath(
  { syncedSkillFolders, bundledSkills, pluginSkills, system }: SkillFinderDependencies,
  skill: CoreSkill,
  repositoryPath: string,
): string | null {
  if (skill.source.kind === 'plugin') return pluginSkills.findPluginSkillPath(skill.name);
  if (skill.source.kind === 'repository') {
    const skillPath = path.join(repositoryPath, skill.source.path, SKILL_FILE_NAME);
    return system.fileExists(skillPath) ? skillPath : null;
  }
  const syncedSkillPath = syncedSkillFolders.buildSkillFilePath(skill.id);
  if (system.fileExists(syncedSkillPath)) return syncedSkillPath;
  return skill.isBuiltIn ? bundledSkills.findBundledSkillPath(skill.name) : null;
}
