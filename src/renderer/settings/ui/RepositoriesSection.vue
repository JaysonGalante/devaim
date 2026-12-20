<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import {
  BaseArticleCard,
  BaseButton,
  BaseErrorMessage,
  BasePill,
  BaseSectionHeader,
  BaseStatusMessage,
  type ButtonHandle,
} from '#renderer/shared/ui/index.ts';
import type { Repository, RepositoryDraft } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import {
  NEW_REPOSITORY,
  type RepositoryFormState,
  type RepositoryOutcome,
  formatRepositoryName,
  toRepositoryDraft,
} from '../domain/repositories.ts';
import type { RepositoriesSectionHandle } from './handles.ts';
import RepositoryForm from './RepositoryForm.vue';

// Settings → Repositories: the repositories available to new projects, each in a card named by its name, the default
// one marked, with the form that adds one on top, or the form that edits one in place of its card. One line tells how
// the last change ended: what it did, or why it failed, which scrolls into view, as in the old section. Each outcome
// writes the status again, and draws the error afresh, so that a screen reader says even the same words again. The
// buttons of the repositories wait while a default is set or a repository removed.
const { repositories, defaultRepositoryId, form, outcome, outcomeCount } = defineProps<{
  repositories: readonly Repository[];
  defaultRepositoryId: string;
  form: RepositoryFormState;
  outcome: RepositoryOutcome | null;
  outcomeCount: number;
  isBusy: boolean;
  isSaving: boolean;
}>();
const emit = defineEmits<{
  showAddForm: [];
  showEditForm: [repositoryId: string];
  closeForm: [];
  save: [draft: RepositoryDraft];
  setDefault: [repositoryId: string];
  remove: [repositoryId: string];
}>();

const cards = computed(() =>
  repositories.map((repository) => ({
    repository,
    name: formatRepositoryName(repository.path),
    isDefault: repository.id === defaultRepositoryId,
    editing: form.kind === 'edit' && form.repositoryId === repository.id ? form : null,
  })),
);
const root = useTemplateRef<HTMLElement>('root');
const addButton = useTemplateRef<ButtonHandle>('add');
const editButtons = new Map<string, ButtonHandle>();

function keepEditButton(repositoryId: string, handle: unknown): void {
  if (handle === null) editButtons.delete(repositoryId);
  else editButtons.set(repositoryId, handle as ButtonHandle);
}

// A failure scrolls its error into view, above the cards, as the old section did.
watch(
  () => outcomeCount,
  async () => {
    if (outcome?.kind !== 'failed') return;
    await nextTick();
    const error = [...(root.value?.children ?? [])].find((child) => child.getAttribute('role') === 'alert');
    error?.scrollIntoView({ block: 'nearest' });
  },
);

defineExpose({
  focusAdd: () => {
    addButton.value?.focus();
  },
  focusEdit: (repositoryId) => {
    (editButtons.get(repositoryId) ?? addButton.value)?.focus();
  },
} satisfies RepositoriesSectionHandle);
</script>

<template>
  <div ref="root" class="settings-section">
    <BaseSectionHeader :title="text('settings.repositories.title')">
      <BaseButton ref="add" :label="text('settings.repositories.add')" :hidden="form.kind === 'add'" @click="emit('showAddForm')" />
    </BaseSectionHeader>
    <p class="muted"><AppText :text="text('settings.repositories.description')" /></p>
    <BaseErrorMessage :key="outcomeCount" :error="outcome?.kind === 'failed' ? outcome.error : null" />
    <BaseStatusMessage is-small :message="outcome?.kind === 'done' ? outcome.message : null" :announcement="outcomeCount" />
    <div class="settings-cards">
      <RepositoryForm
        v-if="form.kind === 'add'"
        :key="form.id"
        :title="text('settings.repositories.add')"
        :initial="NEW_REPOSITORY"
        is-worktree-suggested
        :submit-label="text('settings.repositories.add')"
        :is-saving="isSaving"
        @save="emit('save', $event)"
        @cancel="emit('closeForm')"
      />
      <template v-for="{ repository, name, isDefault, editing } in cards" :key="repository.id">
        <RepositoryForm
          v-if="editing"
          :key="editing.id"
          :title="name"
          :initial="toRepositoryDraft(repository)"
          :submit-label="text('common.save')"
          :is-saving="isSaving"
          @save="emit('save', $event)"
          @cancel="emit('closeForm')"
        />
        <BaseArticleCard v-else is-named-by-title>
          <template #title>{{ name }}<BasePill v-if="isDefault" :label="text('settings.repositories.default')" tone="accent" /></template>
          <template #buttons>
            <BaseButton
              v-if="!isDefault"
              :label="text('settings.repositories.setDefault')"
              :aria-label="text('settings.repositories.setDefaultLabel', { name })"
              :disabled="isBusy"
              @click="emit('setDefault', repository.id)"
            />
            <BaseButton
              :ref="(handle) => keepEditButton(repository.id, handle)"
              :label="text('settings.repositories.edit')"
              :aria-label="text('settings.repositories.editLabel', { name })"
              :disabled="isBusy"
              @click="emit('showEditForm', repository.id)"
            />
            <BaseButton
              :label="text('settings.repositories.remove')"
              variant="danger-quiet"
              :aria-label="text('settings.repositories.removeLabel', { name })"
              :disabled="isBusy"
              @click="emit('remove', repository.id)"
            />
          </template>
          <dl class="repo-details">
            <dt class="muted"><AppText :text="text('common.repository')" /></dt>
            <dd>
              <span class="mono">{{ repository.path }}</span>
            </dd>
            <dt class="muted"><AppText :text="text('settings.repository.worktreeFolder')" /></dt>
            <dd>
              <span class="mono">{{ repository.worktreeDir }}</span>
            </dd>
            <dt class="muted"><AppText :text="text('settings.repository.baseBranch')" /></dt>
            <dd>
              <span class="mono">{{ repository.baseBranch }}</span>
            </dd>
            <dt class="muted"><AppText :text="text('settings.repository.setupCommand')" /></dt>
            <dd>
              <span v-if="repository.setupCommand" class="mono">{{ repository.setupCommand }}</span>
              <span v-else class="muted"><AppText :text="text('settings.repositories.noSetupCommand')" /></span>
            </dd>
          </dl>
        </BaseArticleCard>
      </template>
    </div>
  </div>
</template>
