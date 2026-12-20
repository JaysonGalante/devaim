import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, inject, shallowRef, watch } from 'vue';
import { PROJECT_GATEWAY, projectTypesQuery } from '#renderer/projects/index.ts';
import type { CoreSkillDraft, CoreSkillView, ProjectType, ProjectTypeLabels } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { type SkillAddOutcome, type SkillsStatus, describeSyncResult } from '../domain/core-skills.ts';
import { SKILL_GATEWAY } from './ports.ts';
import { addCoreSkill, coreSkillsQuery, removeCoreSkill, setCoreSkillEnabled, syncCoreSkills } from './queries.ts';

// How a change of a skill ended: done, failed (the screen says why), or ignored, while the same change runs.
export type SkillChangeEnd = 'done' | 'failed' | 'ignored';

export interface CoreSkills {
  // The core skills of every project type, live. Undefined until the first read answers.
  readonly skills: Readonly<Ref<readonly CoreSkillView[] | undefined>>;
  // The project types, which the window reads as it starts.
  readonly projectTypes: Readonly<Ref<ProjectTypeLabels | undefined>>;
  // When the skills were last read or written: the times of their checks are told from it.
  readonly readAt: Readonly<Ref<number>>;
  // What the status line says, and how many times it said something, so that a screen reader says each message, even
  // in the same words.
  readonly status: Readonly<Ref<SkillsStatus | null>>;
  readonly statusCount: Readonly<Ref<number>>;
  readonly isSyncing: Readonly<Ref<boolean>>;
  // The built-in skills whose switch is saved, each with the value asked for.
  readonly switching: Readonly<Ref<ReadonlyMap<string, boolean>>>;
  readonly addingTypes: Readonly<Ref<ReadonlySet<ProjectType>>>;
  readonly addOutcomes: Readonly<Ref<ReadonlyMap<ProjectType, SkillAddOutcome>>>;
  // Checks the skills from GitHub at once, unless a check runs: the status line says how it went.
  readonly syncNow: () => Promise<void>;
  readonly setEnabled: (skillId: string, isEnabled: boolean) => Promise<SkillChangeEnd>;
  // The status line says why a removal failed. Either way, the skills shown tell whether the skill is still there.
  readonly remove: (skillId: string) => Promise<void>;
  readonly add: (draft: CoreSkillDraft) => Promise<SkillChangeEnd>;
}

// The core skills of Settings → Skills, which the settings view reads again each time it shows the section, and the
// changes the user makes there, as the old section made them: one status line for Sync now, and for the switches,
// the removals and the reads that fail; the switches followed skill by skill, and the adds project type by project
// type, while useMutation() follows its last call only. A read or a change that ends well leaves the status line as
// it was. A change that fails reads the skills again, the rule of every screen.
export function useCoreSkills(): CoreSkills {
  const skills = inject(SKILL_GATEWAY);
  const projects = inject(PROJECT_GATEWAY);
  if (!skills || !projects) throw new Error('The skills and projects gateways are not provided: createRendererApp() provides them.');
  const queryClient = useQueryClient();
  const data = { queryClient, skills };
  // errorUpdateCount counts each read that fails, even with the same error.
  const { data: coreSkills, dataUpdatedAt, error: readError, errorUpdateCount } = useQuery(coreSkillsQuery(skills));
  // The labels of the project types hold every message key: TypeScript gives up on useQuery() of their query options
  // (TS2590), not on the same options written out.
  const typesQuery = projectTypesQuery(projects);
  const { data: projectTypes } = useQuery({ queryKey: typesQuery.queryKey, queryFn: () => projects.fetchProjectTypes() });
  const status = shallowRef<SkillsStatus | null>(null);
  const statusCount = shallowRef(0);
  const isSyncing = shallowRef(false);
  const switching = shallowRef<ReadonlyMap<string, boolean>>(new Map());
  const addingTypes = shallowRef<ReadonlySet<ProjectType>>(new Set());
  const addOutcomes = shallowRef<ReadonlyMap<ProjectType, SkillAddOutcome>>(new Map());

  function say(next: SkillsStatus): void {
    status.value = next;
    statusCount.value += 1;
  }

  watch(errorUpdateCount, () => {
    if (readError.value) say({ kind: 'error', error: readError.value });
  });

  function changeSwitching(change: (switches: Map<string, boolean>) => void): void {
    const switches = new Map(switching.value);
    change(switches);
    switching.value = switches;
  }

  function changeAddingTypes(change: (types: Set<ProjectType>) => void): void {
    const types = new Set(addingTypes.value);
    change(types);
    addingTypes.value = types;
  }

  // Shows why an add failed, or hides it, null, as the next add of its project type starts.
  function showAddError(projectType: ProjectType, error: unknown): void {
    const failures = addOutcomes.value.get(projectType)?.failures ?? 0;
    addOutcomes.value = new Map(addOutcomes.value).set(projectType, { error, failures: error === null ? failures : failures + 1 });
  }

  return {
    skills: coreSkills,
    projectTypes,
    readAt: dataUpdatedAt,
    status,
    statusCount,
    isSyncing,
    switching,
    addingTypes,
    addOutcomes,
    syncNow: async () => {
      if (isSyncing.value) return;
      isSyncing.value = true;
      say({ kind: 'message', message: text('settings.skills.checking') });
      try {
        say({ kind: 'message', message: describeSyncResult(await syncCoreSkills(data)) });
      } catch (error) {
        say({ kind: 'error', error });
      } finally {
        isSyncing.value = false;
      }
    },
    setEnabled: async (skillId, isEnabled) => {
      if (switching.value.has(skillId)) return 'ignored';
      changeSwitching((switches) => switches.set(skillId, isEnabled));
      try {
        await setCoreSkillEnabled(data, skillId, isEnabled);
        return 'done';
      } catch (error) {
        say({ kind: 'error', error });
        return 'failed';
      } finally {
        changeSwitching((switches) => switches.delete(skillId));
      }
    },
    remove: async (skillId) => {
      try {
        await removeCoreSkill(data, skillId);
      } catch (error) {
        say({ kind: 'error', error });
      }
    },
    add: async (draft) => {
      const { projectType } = draft;
      if (addingTypes.value.has(projectType)) return 'ignored';
      changeAddingTypes((types) => types.add(projectType));
      showAddError(projectType, null);
      try {
        await addCoreSkill(data, draft);
        return 'done';
      } catch (error) {
        showAddError(projectType, error);
        return 'failed';
      } finally {
        changeAddingTypes((types) => types.delete(projectType));
      }
    },
  };
}
