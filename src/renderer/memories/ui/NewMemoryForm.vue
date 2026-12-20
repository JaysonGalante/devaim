<script setup lang="ts">
import { onMounted, ref, useTemplateRef } from 'vue';
import {
  BaseButton,
  BaseErrorMessage,
  BaseField,
  BaseFormActions,
  BaseSelect,
  BaseSubsectionHeader,
  BaseTextarea,
  BaseTextInput,
  type SelectOption,
  type TextInputHandle,
} from '#renderer/shared/ui/index.ts';
import type { MemoryType, NewMemory } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

// The form of a new memory, in the editor of Settings → Memories: its name, its type, its description and its content.
// The Name field takes the focus as it shows. The fields keep what the user typed when the create fails, which shows
// why: failures draws the error afresh at each failure, so that a screen reader says it again.
const { createError, failures, isCreating } = defineProps<{ createError: Error | null; failures: number; isCreating: boolean }>();
const emit = defineEmits<{ create: [memory: NewMemory] }>();

// An example of a name in kebab-case, the same in every language.
const NAME_EXAMPLE = 'run-types-sync-at-end';
const TYPES: readonly SelectOption<MemoryType>[] = (['user', 'feedback', 'project', 'reference'] as const).map((type) => ({
  value: type,
  label: type,
}));
const name = ref('');
const type = ref<MemoryType>('user');
const description = ref('');
const body = ref('');
const nameInput = useTemplateRef<TextInputHandle>('name');

onMounted(() => {
  nameInput.value?.focus();
});

function create(): void {
  emit('create', { name: name.value.trim(), type: type.value, description: description.value, body: body.value });
}
</script>

<template>
  <form class="settings-form" @submit.prevent="create">
    <BaseSubsectionHeader :title="text('settings.memories.newMemory')" />
    <BaseField :label="text('common.name')">
      <BaseTextInput ref="name" v-model="name" class="mono" :placeholder="NAME_EXAMPLE" required />
    </BaseField>
    <BaseField :label="text('settings.memories.typeLabel')">
      <BaseSelect v-model="type" :options="TYPES" />
    </BaseField>
    <BaseField :label="text('settings.memories.descriptionLabel')">
      <BaseTextInput v-model="description" :placeholder="text('settings.memories.descriptionPlaceholder')" required />
    </BaseField>
    <BaseField :label="text('settings.memories.memoryLabel')">
      <BaseTextarea v-model="body" :placeholder="text('settings.memories.contentPlaceholder')" rows="8" />
    </BaseField>
    <BaseErrorMessage :key="failures" :error="createError" />
    <BaseFormActions>
      <BaseButton :label="text('settings.memories.create')" variant="primary" size="regular" type="submit" :is-busy="isCreating" />
    </BaseFormActions>
  </form>
</template>
