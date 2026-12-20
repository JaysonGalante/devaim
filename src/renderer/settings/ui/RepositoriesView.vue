<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue';
import type { RepositoryDraft } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { type RepositoryChangeEnd, useRepositories } from '../application/use-repositories.ts';
import type { RepositoryFormState } from '../domain/repositories.ts';
import type { RepositoriesSectionHandle } from './handles.ts';
import RepositoriesSection from './RepositoriesSection.vue';

// Settings → Repositories, live from the settings. The focus goes where the old section put it once each change ends:
// to Add repository after an add or a removal, and to the Edit of the repository after its edit, a default set or a
// refused change. A form that closes gives it back to the button that showed it, or to Add repository when that
// repository is gone. A save that ends after the user went to another form moves no focus. The island stays mounted
// while another section shows, so a form, what it holds and the last outcome stay, as the user approved.
const {
  repositories,
  defaultRepositoryId,
  form,
  outcome,
  outcomeCount,
  isBusy,
  isSaving,
  showAddForm,
  showEditForm,
  closeForm,
  save,
  setDefault,
  remove,
} = useRepositories();
const section = useTemplateRef<RepositoriesSectionHandle>('section');

async function focusAfter(closed: RepositoryFormState): Promise<void> {
  await nextTick();
  if (closed.kind === 'edit') section.value?.focusEdit(closed.repositoryId);
  else section.value?.focusAdd();
}

async function saveForm(draft: RepositoryDraft): Promise<void> {
  const saved = form.value;
  if (await save(draft)) await focusAfter(saved);
}

async function cancelForm(): Promise<void> {
  const closed = form.value;
  closeForm();
  await focusAfter(closed);
}

async function focusAfterChange(end: RepositoryChangeEnd, repositoryId: string, focusOnDone: 'add' | 'edit'): Promise<void> {
  await nextTick();
  switch (end) {
    case 'done':
      if (focusOnDone === 'add') section.value?.focusAdd();
      else section.value?.focusEdit(repositoryId);
      return;
    case 'failed':
      section.value?.focusEdit(repositoryId);
      return;
    case 'ignored':
      return;
    default:
      throw new UnreachableCaseError(end);
  }
}

async function setDefaultRepository(repositoryId: string): Promise<void> {
  await focusAfterChange(await setDefault(repositoryId), repositoryId, 'edit');
}

async function removeRepository(repositoryId: string): Promise<void> {
  await focusAfterChange(await remove(repositoryId), repositoryId, 'add');
}
</script>

<template>
  <RepositoriesSection
    v-if="repositories && defaultRepositoryId !== undefined"
    ref="section"
    :repositories="repositories"
    :default-repository-id="defaultRepositoryId"
    :form="form"
    :outcome="outcome"
    :outcome-count="outcomeCount"
    :is-busy="isBusy"
    :is-saving="isSaving"
    @show-add-form="showAddForm"
    @show-edit-form="showEditForm"
    @close-form="cancelForm"
    @save="saveForm"
    @set-default="setDefaultRepository"
    @remove="removeRepository"
  />
</template>
