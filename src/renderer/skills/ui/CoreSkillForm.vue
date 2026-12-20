<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseErrorMessage, BaseField, BaseSelect, BaseTextInput, type TextInputHandle } from '#renderer/shared/ui/index.ts';
import type { CoreSkillDraft, ProjectType, SkillUsage } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import {
  type AddedSkillSourceKind,
  EMPTY_SKILL_FORM,
  SKILL_FORM_EXAMPLES,
  SKILL_SOURCE_CHOICES,
  SKILL_USAGE_CHOICES,
  describeFolderField,
  toCoreSkillDraft,
} from '../domain/core-skills.ts';
import type { CoreSkillFormHandle } from './handles.ts';

// The form that adds a skill to a project type, folded under "Add a skill" at the bottom of its card, as the old
// section drew it. It shows the fields of the source chosen: the repository and the branch for GitHub, no folder for a
// plugin; the others stay hidden with what they hold. The folder shows the folder of the name typed. Only feature
// projects ask what the skill is used for. The button stays focused while it adds, as the user approved, and the error
// says why the main process refused the skill, drawn afresh at each failure, so that a screen reader says it again.
const { projectType, typeLabel, isAdding, error, failures } = defineProps<{
  projectType: ProjectType;
  typeLabel: Text | string;
  isAdding: boolean;
  error: unknown;
  failures: number;
}>();
const emit = defineEmits<{ add: [draft: CoreSkillDraft] }>();

const render = useText();
const formLabel = computed(() => text('settings.skills.addSkillLabel', { type: typeLabel }));
const name = ref(EMPTY_SKILL_FORM.name);
const sourceKind = ref<AddedSkillSourceKind>(EMPTY_SKILL_FORM.sourceKind);
const usage = ref<SkillUsage>(EMPTY_SKILL_FORM.usage);
const repo = ref(EMPTY_SKILL_FORM.repo);
const branch = ref(EMPTY_SKILL_FORM.ref);
const folder = ref(EMPTY_SKILL_FORM.folder);
const folderField = computed(() => describeFolderField({ name: name.value, sourceKind: sourceKind.value }));
const summary = useTemplateRef<HTMLElement>('summary');
const nameInput = useTemplateRef<TextInputHandle>('name');

function add(): void {
  emit(
    'add',
    toCoreSkillDraft(projectType, {
      name: name.value,
      sourceKind: sourceKind.value,
      usage: usage.value,
      repo: repo.value,
      ref: branch.value,
      folder: folder.value,
    }),
  );
}

defineExpose({
  clear: () => {
    name.value = EMPTY_SKILL_FORM.name;
    repo.value = EMPTY_SKILL_FORM.repo;
    branch.value = EMPTY_SKILL_FORM.ref;
    folder.value = EMPTY_SKILL_FORM.folder;
    nameInput.value?.focus();
  },
  focusSummary: () => {
    summary.value?.focus();
  },
} satisfies CoreSkillFormHandle);
</script>

<template>
  <details class="skill-add">
    <summary ref="summary" class="skill-add-summary"><AppText :text="text('settings.skills.addSkill')" /></summary>
    <form class="skill-form" :aria-label="render(formLabel)" @submit.prevent="add">
      <div class="skill-form-row">
        <BaseField :label="text('common.name')" :hint="text('settings.skills.nameHint')">
          <BaseTextInput
            ref="name"
            v-model="name"
            class="mono"
            autocomplete="off"
            spellcheck="false"
            :placeholder="SKILL_FORM_EXAMPLES.name"
          />
        </BaseField>
        <BaseField :label="text('settings.skills.source')">
          <BaseSelect v-model="sourceKind" :options="SKILL_SOURCE_CHOICES" />
        </BaseField>
        <BaseField v-if="projectType === 'feature'" :label="text('settings.skills.useAs')">
          <BaseSelect v-model="usage" :options="SKILL_USAGE_CHOICES" />
        </BaseField>
      </div>
      <div class="skill-form-row" :hidden="sourceKind !== 'github'">
        <BaseField :label="text('common.repository')">
          <BaseTextInput v-model="repo" class="mono" autocomplete="off" spellcheck="false" :placeholder="SKILL_FORM_EXAMPLES.repo" />
        </BaseField>
        <BaseField :label="text('settings.skills.branch')" :hint="text('settings.skills.branchHint')">
          <BaseTextInput v-model="branch" class="mono" autocomplete="off" spellcheck="false" :placeholder="SKILL_FORM_EXAMPLES.ref" />
        </BaseField>
      </div>
      <BaseField :label="text('common.folder')" :hint="folderField.hint" :hidden="sourceKind === 'plugin'">
        <BaseTextInput v-model="folder" class="mono" autocomplete="off" spellcheck="false" :placeholder="folderField.placeholder" />
      </BaseField>
      <BaseErrorMessage :key="failures" :error="error" />
      <BaseButton :label="text('settings.skills.add')" type="submit" :aria-label="formLabel" :is-busy="isAdding" />
    </form>
  </details>
</template>
