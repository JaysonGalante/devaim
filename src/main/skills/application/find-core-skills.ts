import path from 'node:path';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { CoreSkill, Project, ProjectType } from '#shared/contract';
import { SKILL_FILE_NAME, filterSkillsOfType } from '../domain/core-skills.ts';
import type { CoreSkillStore, PluginSkillFinder, SyncedSkillFolders } from './ports.ts';

export interface SkillFinderDependencies {
  coreSkills: CoreSkillStore;
  syncedSkillFolders: SyncedSkillFolders;
  pluginSkills: PluginSkillFinder;
  system: SystemGateway;
}

export interface SkillLocation {
  skill: CoreSkill;
  skillPath: string | null;
}

export function findProjectSkills(dependencies: SkillFinderDependencies, project: Pick<Project, 'type' | 'worktreePath'>): SkillLocation[] {
  return findSkillsOfType(dependencies, project.type, project.worktreePath);
}

export function findSkillsOfType(dependencies: SkillFinderDependencies, projectType: ProjectType, repositoryPath: string): SkillLocation[] {
  return filterSkillsOfType(dependencies.coreSkills.fetchAll(), projectType).map((skill) => ({
    skill,
    skillPath: findSkillPath(dependencies, skill, repositoryPath),
  }));
}

function findSkillPath(
  { syncedSkillFolders, pluginSkills, system }: SkillFinderDependencies,
  skill: CoreSkill,
  repositoryPath: string,
): string | null {
  if (skill.source.kind === 'plugin') return pluginSkills.findPluginSkillPath(skill.name);
  const skillPath =
    skill.source.kind === 'repository'
      ? path.join(repositoryPath, skill.source.path, SKILL_FILE_NAME)
      : syncedSkillFolders.buildSkillFilePath(skill.id);
  return system.fileExists(skillPath) ? skillPath : null;
}
