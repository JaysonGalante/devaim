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

// A built-in skill that its source does not hold, such as a repository without .claude/skills/<name>, falls back to the
// copy shipped with devaim. The source's own copy wins when it exists.
function findSkillPath(dependencies: SkillFinderDependencies, skill: CoreSkill, repositoryPath: string): string | null {
  const sourceSkillPath = findSourceSkillPath(dependencies, skill, repositoryPath);
  if (sourceSkillPath) return sourceSkillPath;
  return skill.isBuiltIn ? dependencies.bundledSkills.findBundledSkillPath(skill.name) : null;
}

function findSourceSkillPath(
  { syncedSkillFolders, bundledSkills, pluginSkills, system }: SkillFinderDependencies,
  skill: CoreSkill,
  repositoryPath: string,
): string | null {
  if (skill.source.kind === 'app') return bundledSkills.findBundledSkillPath(skill.name);
  if (skill.source.kind === 'plugin') return pluginSkills.findPluginSkillPath(skill.name);
  const skillPath =
    skill.source.kind === 'repository'
      ? path.join(repositoryPath, skill.source.path, SKILL_FILE_NAME)
      : syncedSkillFolders.buildSkillFilePath(skill.id);
  return system.fileExists(skillPath) ? skillPath : null;
}
