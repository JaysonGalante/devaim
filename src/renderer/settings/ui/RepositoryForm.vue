<script setup lang="ts">
import { type WritableComputedRef, computed, onMounted, shallowRef, useTemplateRef } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseArticleCard, BaseButton, BaseField, BaseFormActions, BaseTextInput, type TextInputHandle } from '#renderer/shared/ui/index.ts';
import type { RepositoryDraft } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { suggestWorktreeFolder } from '../domain/repositories.ts';

// The form that adds a repository, or edits one in place of its card, in Settings → Repositories: a card of its own,
// whose form is named by its title. The Repository field takes the focus as it shows. The form that adds one fills in
// the worktree folder from the path, until the user edits it. Each field shows what the repository holds, live, until
// the user changes it, then keeps what was typed until the form closes, even while a default is set or a repository
// removed, or when the save fails: a form left open never saves back an old value over a change made meanwhile. The
// button stays focused while busy, as the user approved.
const props = defineProps<{
  title: Text | string;
  initial: RepositoryDraft;
  isWorktreeSuggested?: boolean;
  submitLabel: Text;
  isSaving: boolean;
}>();
const emit = defineEmits<{ save: [draft: RepositoryDraft]; cancel: [] }>();

const render = useText();
// What the user typed in each field, which the field shows rather than what the repository holds.
const typed = shallowRef<Partial<RepositoryDraft>>({});
const path = field('path');
const worktreeDir = field('worktreeDir');
const baseBranch = field('baseBranch');
const setupCommand = field('setupCommand');
let isWorktreeEdited = !props.isWorktreeSuggested;
const pathInput = useTemplateRef<TextInputHandle>('path');

onMounted(() => {
  pathInput.value?.focus();
});

function field(key: keyof RepositoryDraft): WritableComputedRef<string> {
  return computed({
    get: () => typed.value[key] ?? props.initial[key],
    set: (value) => {
      typed.value = { ...typed.value, [key]: value };
    },
  });
}

function suggestWorktree(repositoryPath: string): void {
  if (!isWorktreeEdited) worktreeDir.value = suggestWorktreeFolder(repositoryPath);
}

function keepWorktree(): void {
  isWorktreeEdited = true;
}

function save(): void {
  emit('save', { path: path.value, worktreeDir: worktreeDir.value, baseBranch: baseBranch.value, setupCommand: setupCommand.value });
}
</script>

<template>
  <BaseArticleCard :title="title">
    <form class="settings-form" :aria-label="render(title)" @submit.prevent="save">
      <BaseField :label="text('common.repository')" :hint="text('settings.repository.repositoryHint')">
        <BaseTextInput ref="path" v-model="path" class="mono" autocomplete="off" spellcheck="false" @update:model-value="suggestWorktree" />
      </BaseField>
      <BaseField :label="text('settings.repository.worktreeFolder')">
        <BaseTextInput v-model="worktreeDir" class="mono" autocomplete="off" spellcheck="false" @update:model-value="keepWorktree" />
      </BaseField>
      <BaseField :label="text('settings.repository.baseBranch')">
        <BaseTextInput v-model="baseBranch" class="mono" autocomplete="off" spellcheck="false" />
      </BaseField>
      <BaseField :label="text('settings.repository.setupCommand')" :hint="text('settings.repository.setupHint')">
        <BaseTextInput v-model="setupCommand" class="mono" autocomplete="off" spellcheck="false" />
      </BaseField>
      <BaseFormActions>
        <BaseButton :label="submitLabel" variant="primary" size="regular" type="submit" :is-busy="isSaving" />
        <BaseButton :label="text('common.cancel')" variant="quiet" size="regular" @click="emit('cancel')" />
      </BaseFormActions>
    </form>
  </BaseArticleCard>
</template>
