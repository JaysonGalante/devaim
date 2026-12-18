import { type QueryClient, queryOptions } from '@tanstack/vue-query';
import { markReviewsStale } from '#renderer/agents/index.ts';
import { type SettingsGateway, settingsQuery } from '#renderer/settings/index.ts';
import { markStale, runChange, watchData, write } from '#renderer/shared/cache/index.ts';
import type { CoreSkillDraft, CoreSkillView } from '#shared/contract';
import type { SkillGateway } from './ports.ts';

export interface SkillData {
  queryClient: QueryClient;
  skills: SkillGateway;
}

// What connectSkills() watches: the main process looks for the skills of a repository in the repository of the settings.
export interface SkillSources {
  queryClient: QueryClient;
  skills: SkillGateway;
  settings: SettingsGateway;
}

const CORE_SKILLS_KEY = ['skills', 'core'] as const;

// Read again each time it is asked for, as the skills of a repository and of a plugin change outside devaim: the core
// skills of each project type, and whether each was found.
export function coreSkillsQuery(skills: SkillGateway) {
  return queryOptions({ queryKey: CORE_SKILLS_KEY, queryFn: () => skills.listCoreSkills() });
}

// The old window reads at the moments it always has: each call reaches the main process, even while an earlier read
// of the same data is still running, and writes what it reads.
export async function readCoreSkills({ queryClient, skills }: SkillData): Promise<CoreSkillView[]> {
  return write(queryClient, coreSkillsQuery(skills).queryKey, await skills.listCoreSkills());
}

// Marks stale the core skills when the repository of the settings changes, and the core skills and the reviews of every
// project when the main process synced the skills from GitHub, which coreSkillsSynced tells without them, until the
// returned function is called.
export function connectSkills({ queryClient, skills, settings }: SkillSources): () => void {
  const stops = [
    watchData(queryClient, settingsQuery(settings).queryKey, (previous, next) =>
      previous.repoPath === next.repoPath ? [] : [CORE_SKILLS_KEY],
    ),
    skills.onCoreSkillsSynced(() => void markSkillsStale(queryClient)),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

// Each change writes the core skills the main process returns, and marks stale the reviews of every project, which
// come from the core skills. A change that fails marks both stale.

export function addCoreSkill(data: SkillData, draft: CoreSkillDraft): Promise<CoreSkillView[]> {
  return changeCoreSkills(data, () => data.skills.addCoreSkill(draft));
}

export function removeCoreSkill(data: SkillData, skillId: string): Promise<CoreSkillView[]> {
  return changeCoreSkills(data, () => data.skills.removeCoreSkill(skillId));
}

export function setCoreSkillEnabled(data: SkillData, skillId: string, isEnabled: boolean): Promise<CoreSkillView[]> {
  return changeCoreSkills(data, () => data.skills.setCoreSkillEnabled(skillId, isEnabled));
}

export function syncCoreSkills(data: SkillData): Promise<CoreSkillView[]> {
  return changeCoreSkills(data, () => data.skills.syncCoreSkills());
}

async function changeCoreSkills({ queryClient, skills }: SkillData, call: () => Promise<CoreSkillView[]>): Promise<CoreSkillView[]> {
  const coreSkills = write(queryClient, coreSkillsQuery(skills).queryKey, await runChange(call, () => markSkillsStale(queryClient)));
  await markReviewsStale(queryClient);
  return coreSkills;
}

async function markSkillsStale(queryClient: QueryClient): Promise<void> {
  await Promise.all([markStale(queryClient, [CORE_SKILLS_KEY]), markReviewsStale(queryClient)]);
}
