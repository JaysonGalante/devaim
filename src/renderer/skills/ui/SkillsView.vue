<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue';
import type { CoreSkillDraft, ProjectType } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { useCoreSkills } from '../application/use-core-skills.ts';
import type { SkillsSectionHandle } from './handles.ts';
import SkillsSection from './SkillsSection.vue';

// Settings → Skills, live from the core skills, which the settings view reads again each time it shows the section.
// The focus goes where the old section put it once each change ends: back to a switch once its change is saved, and,
// as the user approved, once it fails too; after a removal, to the row that takes its place, else to the last row, else
// to "Add a skill", and so too, as the user approved, after a removal that fails as the skill is already gone; after an
// add, to the Name of its form, emptied. A read draws no list again: the focus stays where
// it is, as the user approved. The island stays mounted while another section shows: the forms keep what they hold.
const {
  skills,
  projectTypes,
  readAt,
  status,
  statusCount,
  isSyncing,
  switching,
  addingTypes,
  addOutcomes,
  syncNow,
  setEnabled,
  remove,
  add,
} = useCoreSkills();
const section = useTemplateRef<SkillsSectionHandle>('section');

async function setSkillEnabled(skillId: string, isEnabled: boolean): Promise<void> {
  const end = await setEnabled(skillId, isEnabled);
  switch (end) {
    case 'done':
    case 'failed':
      await nextTick();
      section.value?.focusSwitch(skillId);
      return;
    case 'ignored':
      return;
    default:
      throw new UnreachableCaseError(end);
  }
}

async function removeSkill(skillId: string, projectType: ProjectType, index: number): Promise<void> {
  await remove(skillId);
  await nextTick();
  section.value?.focusAfterRemoval(projectType, index, skillId);
}

async function addSkill(draft: CoreSkillDraft): Promise<void> {
  const end = await add(draft);
  switch (end) {
    case 'done':
      await nextTick();
      section.value?.clearForm(draft.projectType);
      return;
    case 'failed':
    case 'ignored':
      return;
    default:
      throw new UnreachableCaseError(end);
  }
}
</script>

<template>
  <SkillsSection
    v-if="projectTypes"
    ref="section"
    :project-types="projectTypes"
    :skills="skills"
    :read-at="readAt"
    :status="status"
    :status-count="statusCount"
    :is-syncing="isSyncing"
    :switching="switching"
    :adding-types="addingTypes"
    :add-outcomes="addOutcomes"
    @sync-now="syncNow"
    @set-enabled="setSkillEnabled"
    @remove="removeSkill"
    @add="addSkill"
  />
</template>
