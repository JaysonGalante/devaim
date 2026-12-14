import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { CoreSkill, CoreSkillDraft, CoreSkillView } from '#shared/contract';
import { buildCoreSkill, filterSkillsOfType } from '../domain/core-skills.ts';
import { type SkillFinderDependencies, locateSkills } from './find-core-skills.ts';
import { type SkillSyncDependencies, syncGithubSkill, syncGithubSkills } from './sync-core-skills.ts';

export interface CoreSkillDependencies extends SkillFinderDependencies, SkillSyncDependencies {
  settings: SettingsStore;
}

export function listCoreSkills(dependencies: CoreSkillDependencies): CoreSkillView[] {
  const { repoPath } = dependencies.settings.fetch();
  return locateSkills(dependencies, dependencies.coreSkills.fetchAll(), repoPath).map(({ skill, skillPath }) => ({
    ...skill,
    isFound: skillPath !== null,
    sync: dependencies.skillSyncs.has(skill.id) ? dependencies.skillSyncs.fetch(skill.id) : null,
  }));
}

export async function addCoreSkill(dependencies: CoreSkillDependencies, draft: CoreSkillDraft): Promise<CoreSkillView[]> {
  const skillsOfType = filterSkillsOfType(dependencies.coreSkills.fetchAll(), draft.projectType);
  const skill = buildCoreSkill(draft, skillsOfType);
  dependencies.coreSkills.saveAddedSkills(skill.projectType, [...skillsOfType.filter(({ isBuiltIn }) => !isBuiltIn), skill]);
  if (skill.source.kind === 'github') await syncGithubSkill(dependencies, { ...skill, source: skill.source });
  return listCoreSkills(dependencies);
}

export function removeCoreSkill(dependencies: CoreSkillDependencies, skillId: string): CoreSkillView[] {
  const skills = dependencies.coreSkills.fetchAll();
  const skill = skills.find((candidate) => candidate.id === skillId && !candidate.isBuiltIn);
  if (!skill) throw new Error(`No added core skill with id ${skillId}.`);
  dependencies.coreSkills.saveAddedSkills(
    skill.projectType,
    filterSkillsOfType(skills, skill.projectType).filter((candidate) => !candidate.isBuiltIn && candidate.id !== skillId),
  );
  deleteSyncedSkill(dependencies, skill);
  return listCoreSkills(dependencies);
}

export async function setCoreSkillEnabled(
  dependencies: CoreSkillDependencies,
  skillId: string,
  isEnabled: boolean,
): Promise<CoreSkillView[]> {
  const skills = dependencies.coreSkills.fetchAll();
  const skill = skills.find((candidate) => candidate.id === skillId && candidate.isBuiltIn);
  if (!skill) throw new Error(`No built-in core skill with id ${skillId}.`);
  const otherDisabledSkillIds = filterSkillsOfType(skills, skill.projectType)
    .filter((candidate) => candidate.isBuiltIn && !candidate.isEnabled && candidate.id !== skillId)
    .map(({ id }) => id);
  dependencies.coreSkills.saveDisabledSkillIds(skill.projectType, isEnabled ? otherDisabledSkillIds : [...otherDisabledSkillIds, skillId]);
  if (isEnabled && skill.source.kind === 'github') await syncGithubSkill(dependencies, { ...skill, isEnabled, source: skill.source });
  return listCoreSkills(dependencies);
}

export async function syncCoreSkills(dependencies: CoreSkillDependencies): Promise<CoreSkillView[]> {
  await syncGithubSkills(dependencies);
  return listCoreSkills(dependencies);
}

function deleteSyncedSkill({ skillSyncs, syncedSkillFolders }: CoreSkillDependencies, skill: CoreSkill): void {
  if (skill.source.kind !== 'github') return;
  if (skillSyncs.has(skill.id)) skillSyncs.remove(skill.id);
  syncedSkillFolders.remove(skill.id);
}
