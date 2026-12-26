<script setup lang="ts">
import { computed } from 'vue';
import { AppText, formatRelativeTime, useLanguage, useText } from '#renderer/shared/i18n/index.ts';
import {
  BaseButton,
  BaseCard,
  BaseErrorText,
  BaseHint,
  BasePill,
  BaseRefreshButton,
  BaseSectionHeader,
  BaseStatusMessage,
  BaseSwitch,
  type ButtonHandle,
  type SwitchHandle,
} from '#renderer/shared/ui/index.ts';
import type { CoreSkillDraft, CoreSkillView, ProjectType, ProjectTypeLabels } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import {
  type SkillAddOutcome,
  type SkillsStatus,
  chooseRowAfterRemoval,
  describeLastCheck,
  describeLastCheckFailure,
  describeMissingSkill,
  describeProjectTypeSkills,
  describeSkillsStatus,
  describeSource,
  describeUsage,
} from '../domain/core-skills.ts';
import CoreSkillForm from './CoreSkillForm.vue';
import type { CoreSkillFormHandle, SkillsSectionHandle } from './handles.ts';

// Settings → Skills: a card for each project type, listing its core skills, then the form that adds one. A built-in
// skill turns on and off with its switch, which waits while it saves; an added skill has its Remove. Each row says
// where the skill comes from, why it is not found, and the last check of a skill from GitHub, timed from when the
// skills were read. One status line says how Sync now went, or why Sync now, a switch, a removal or a read failed (an
// add says why in its form), and says each message again, even in the same words. The lists stay empty until the skills are read, as in the old section. Sync now stays
// focused while it checks, as the user approved.
const { projectTypes, skills, readAt, status, statusCount, switching, addOutcomes } = defineProps<{
  projectTypes: ProjectTypeLabels;
  skills: readonly CoreSkillView[] | undefined;
  readAt: number;
  status: SkillsStatus | null;
  statusCount: number;
  isSyncing: boolean;
  switching: ReadonlyMap<string, boolean>;
  addingTypes: ReadonlySet<ProjectType>;
  addOutcomes: ReadonlyMap<ProjectType, SkillAddOutcome>;
}>();
const emit = defineEmits<{
  syncNow: [];
  setEnabled: [skillId: string, isEnabled: boolean];
  remove: [skillId: string, projectType: ProjectType, index: number];
  add: [draft: CoreSkillDraft];
}>();

const render = useText();
const language = useLanguage();
const cards = computed(() =>
  (Object.keys(projectTypes) as ProjectType[]).map((projectType) => {
    const label = text(projectTypes[projectType].label);
    return {
      projectType,
      label,
      hint: describeProjectTypeSkills(projectType),
      listLabel: text('settings.skills.typeSkillsLabel', { type: label }),
      rows: skills?.filter((skill) => skill.projectType === projectType).map((skill) => describeRow(projectType, skill)),
      outcome: addOutcomes.get(projectType),
    };
  }),
);
// The switch or the Remove of each skill, and the form of each project type, to give them the focus.
const controls = new Map<string, SwitchHandle | ButtonHandle>();
const forms = new Map<ProjectType, CoreSkillFormHandle>();

function describeRow(projectType: ProjectType, skill: CoreSkillView) {
  const sync = skill.isEnabled ? skill.sync : null;
  return {
    skill,
    usage: projectType === 'feature' ? describeUsage(skill.usage) : null,
    source: describeSource(skill),
    missing: describeMissingSkill(skill),
    lastCheck: sync ? describeLastCheck(sync, formatRelativeTime(sync.checkedAt, language, readAt)) : null,
    lastCheckFailure: sync ? describeLastCheckFailure(sync) : null,
  };
}

function keepControl(skillId: string, handle: unknown): void {
  if (handle === null) controls.delete(skillId);
  else controls.set(skillId, handle as SwitchHandle | ButtonHandle);
}

function keepForm(projectType: ProjectType, handle: unknown): void {
  if (handle === null) forms.delete(projectType);
  else forms.set(projectType, handle as CoreSkillFormHandle);
}

defineExpose({
  focusSwitch: (skillId) => {
    controls.get(skillId)?.focus();
  },
  focusAfterRemoval: (projectType, index, skillId) => {
    if (controls.has(skillId)) return;
    const rows = skills?.filter((skill) => skill.projectType === projectType) ?? [];
    const row = chooseRowAfterRemoval(index, rows.length);
    if (row === null) forms.get(projectType)?.focusSummary();
    else controls.get(rows[row]?.id ?? '')?.focus();
  },
  clearForm: (projectType) => {
    forms.get(projectType)?.clear();
  },
} satisfies SkillsSectionHandle);
</script>

<template>
  <div class="settings-section">
    <BaseSectionHeader :title="text('settings.skills.title')">
      <BaseRefreshButton :label="text('settings.skills.syncNow')" :is-reading="isSyncing" @click="emit('syncNow')" />
    </BaseSectionHeader>
    <p class="muted"><AppText :text="text('settings.skills.description')" /></p>
    <BaseHint :message="text('settings.skills.repositoryHint')" />
    <BaseStatusMessage is-small :message="describeSkillsStatus(status)" :announcement="statusCount" />
    <div class="settings-cards">
      <BaseCard v-for="card in cards" :key="card.projectType" :title="card.label" :label="card.label">
        <BaseHint :message="card.hint" />
        <div class="skill-list-area">
          <template v-if="card.rows">
            <p v-if="card.rows.length === 0" class="muted"><AppText :text="text('settings.skills.empty')" /></p>
            <ul v-else class="skill-list" :aria-label="render(card.listLabel)">
              <li
                v-for="({ skill, usage, source, missing, lastCheck, lastCheckFailure }, index) in card.rows"
                :key="skill.id"
                class="skill-row"
                :aria-busy="switching.has(skill.id) ? 'true' : undefined"
              >
                <div class="skill-text">
                  <span class="skill-heading">
                    <span class="skill-name mono">{{ skill.name }}</span>
                    <BasePill v-if="skill.isBuiltIn" :label="text('settings.skills.builtIn')" tone="neutral" />
                  </span>
                  <BaseHint v-if="usage" :message="usage" />
                  <BaseHint :message="source" />
                  <BaseHint v-if="missing" :message="missing" />
                  <BaseHint v-if="lastCheck" :message="lastCheck" />
                  <BaseErrorText v-if="lastCheckFailure" :message="lastCheckFailure" />
                </div>
                <BasePill
                  v-if="skill.isEnabled"
                  :label="text(skill.isFound ? 'settings.skills.found' : 'settings.skills.notFound')"
                  :tone="skill.isFound ? 'success' : 'warning'"
                />
                <span class="skill-action">
                  <BaseSwitch
                    v-if="skill.isBuiltIn"
                    :ref="(handle) => keepControl(skill.id, handle)"
                    :model-value="switching.get(skill.id) ?? skill.isEnabled"
                    :label="text('settings.skills.useSkillLabel', { name: skill.name })"
                    is-alone
                    :disabled="switching.has(skill.id)"
                    @update:model-value="emit('setEnabled', skill.id, $event)"
                  />
                  <BaseButton
                    v-else
                    :ref="(handle) => keepControl(skill.id, handle)"
                    :label="text('settings.skills.remove')"
                    variant="danger-quiet"
                    :aria-label="text('settings.skills.removeLabel', { name: skill.name })"
                    @click="emit('remove', skill.id, card.projectType, index)"
                  />
                </span>
              </li>
            </ul>
          </template>
        </div>
        <CoreSkillForm
          :ref="(handle) => keepForm(card.projectType, handle)"
          :project-type="card.projectType"
          :type-label="card.label"
          :is-adding="addingTypes.has(card.projectType)"
          :error="card.outcome?.error ?? null"
          :failures="card.outcome?.failures ?? 0"
          @add="emit('add', $event)"
        />
      </BaseCard>
    </div>
  </div>
</template>
