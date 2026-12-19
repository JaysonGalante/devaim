import type { CoreSkill, DevaimEvents, SkillSync } from '#shared/contract';
import { encodeErrorMessage } from '#shared/errors.ts';
import { SKILL_SYNC_INTERVAL_MS, isSameSkill } from '../domain/core-skills.ts';
import type { CoreSkillStore, GithubFolderSource, SkillSyncRepository, SyncedSkillFolders } from './ports.ts';

export interface SkillSyncDependencies {
  coreSkills: CoreSkillStore;
  skillSyncs: SkillSyncRepository;
  syncedSkillFolders: SyncedSkillFolders;
  githubFolders: GithubFolderSource;
}

type GithubSkill = CoreSkill & { source: { kind: 'github' } };

export function startCoreSkillSync(
  dependencies: SkillSyncDependencies & { notify(event: 'coreSkillsSynced', payload: DevaimEvents['coreSkillsSynced']): void },
): NodeJS.Timeout {
  const sync = () =>
    syncGithubSkills(dependencies)
      .then(() => dependencies.notify('coreSkillsSynced', { checkedAt: new Date().toISOString() }))
      .catch((error: Error) => console.warn(`The skills did not sync: ${error.message}`));
  void sync();
  return setInterval(sync, SKILL_SYNC_INTERVAL_MS);
}

export async function syncGithubSkills(dependencies: SkillSyncDependencies): Promise<void> {
  const skills = dependencies.coreSkills.fetchAll();
  forgetSyncsOfOtherSources(dependencies, skills);
  const githubSkills = skills.filter((skill): skill is GithubSkill => skill.source.kind === 'github' && skill.isEnabled);
  for (const skill of githubSkills) await syncGithubSkill(dependencies, skill);
}

// devaim's own skills were synced from GitHub before they came with the app. Their records go, so Settings → Skills
// shows no commit for them. Their files stay: the briefs of older projects still name them.
function forgetSyncsOfOtherSources({ skillSyncs }: SkillSyncDependencies, skills: CoreSkill[]): void {
  for (const skill of skills) {
    if (skill.source.kind !== 'github' && skillSyncs.has(skill.id)) skillSyncs.remove(skill.id);
  }
}

export async function syncGithubSkill(dependencies: SkillSyncDependencies, skill: GithubSkill): Promise<void> {
  const { skillSyncs, syncedSkillFolders, githubFolders } = dependencies;
  const { repo, ref, path: folder } = skill.source;
  const previousSync = skillSyncs.has(skill.id) ? skillSyncs.fetch(skill.id) : null;
  let skillSync: SkillSync;
  try {
    const commit = await githubFolders.fetchFolderCommit({ repo, ref, folder });
    if (!isStillConfigured(dependencies, skill)) return;
    if (commit !== previousSync?.commit || !syncedSkillFolders.has(skill.id)) {
      await syncedSkillFolders.replace(skill.id, (directory) => githubFolders.downloadFolder({ repo, commit, folder, directory }));
    }
    skillSync = { id: skill.id, commit, checkedAt: new Date().toISOString(), errorMessage: null };
  } catch (error) {
    skillSync = {
      id: skill.id,
      commit: previousSync?.commit ?? null,
      checkedAt: new Date().toISOString(),
      errorMessage: encodeErrorMessage(error),
    };
  }
  if (!isStillConfigured(dependencies, skill)) {
    syncedSkillFolders.remove(skill.id);
    return;
  }
  saveSkillSync(skillSyncs, skillSync);
}

function isStillConfigured({ coreSkills }: SkillSyncDependencies, skill: CoreSkill): boolean {
  return coreSkills.fetchAll().some((configuredSkill) => isSameSkill(configuredSkill, skill));
}

function saveSkillSync(skillSyncs: SkillSyncRepository, skillSync: SkillSync): void {
  if (skillSyncs.has(skillSync.id)) skillSyncs.update(skillSync.id, skillSync);
  else skillSyncs.insert(skillSync);
}
