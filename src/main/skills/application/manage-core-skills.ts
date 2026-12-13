import { PROJECT_TYPE_NAMES, isProjectType } from '#main/projects/domain/project-types.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { CoreSkill, CoreSkillDraft, CoreSkillView, ProjectType } from '#shared/contract';
import { text } from '#shared/errors.ts';
import { buildCoreSkill, filterSkillsOfType } from '../domain/core-skills.ts';
import { type SkillFinderDependencies, findSkillsOfType } from './find-core-skills.ts';
import { type SkillSyncDependencies, syncGithubSkill, syncGithubSkills } from './sync-core-skills.ts';

export interface CoreSkillDependencies extends SkillFinderDependencies, SkillSyncDependencies {
  settings: SettingsStore;
  confirmation: Confirmation;
}

const RESTORE_MESSAGES = {
  bug: text('Restore the default skills of Bug investigation?'),
  dri: text('Restore the default skills of DRI project?'),
  feature: text('Restore the default skills of Feature implementation?'),
};

export function listCoreSkills(dependencies: CoreSkillDependencies): CoreSkillView[] {
  const { repoPath } = dependencies.settings.fetch();
  return PROJECT_TYPE_NAMES.flatMap((projectType) =>
    findSkillsOfType(dependencies, projectType, repoPath).map(({ skill, skillPath }) => ({
      ...skill,
      isFound: skillPath !== null,
      sync: dependencies.skillSyncs.has(skill.id) ? dependencies.skillSyncs.fetch(skill.id) : null,
    })),
  );
}

export async function addCoreSkill(dependencies: CoreSkillDependencies, draft: CoreSkillDraft): Promise<CoreSkillView[]> {
  const skillsOfType = filterSkillsOfType(dependencies.coreSkills.fetchAll(), draft.projectType);
  const skill = buildCoreSkill(draft, skillsOfType);
  dependencies.coreSkills.saveSkillsOfType(skill.projectType, [...skillsOfType, skill]);
  if (skill.source.kind === 'github') await syncGithubSkill(dependencies, { ...skill, source: skill.source });
  return listCoreSkills(dependencies);
}

export function removeCoreSkill(dependencies: CoreSkillDependencies, skillId: string): CoreSkillView[] {
  const skills = dependencies.coreSkills.fetchAll();
  const skill = skills.find((candidate) => candidate.id === skillId);
  if (!skill) throw new Error(`No core skill with id ${skillId}.`);
  dependencies.coreSkills.saveSkillsOfType(
    skill.projectType,
    filterSkillsOfType(skills, skill.projectType).filter((candidate) => candidate.id !== skillId),
  );
  deleteSyncedSkill(dependencies, skill);
  return listCoreSkills(dependencies);
}

export async function restoreDefaultCoreSkills(dependencies: CoreSkillDependencies, projectType: ProjectType): Promise<boolean> {
  if (!isProjectType(projectType)) throw new Error(`Unknown project type ${projectType}.`);
  const isConfirmed = await dependencies.confirmation.confirm({
    message: RESTORE_MESSAGES[projectType],
    details: [text('The skills you added to it are removed.')],
    confirmLabel: text('Restore the defaults'),
  });
  if (!isConfirmed) return false;
  for (const skill of filterSkillsOfType(dependencies.coreSkills.fetchAll(), projectType)) deleteSyncedSkill(dependencies, skill);
  dependencies.coreSkills.saveSkillsOfType(projectType, null);
  return true;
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
