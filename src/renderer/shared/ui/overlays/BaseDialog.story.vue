<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { markRaw, reactive } from 'vue';
import { text } from '#shared/i18n/text.ts';
import BaseButton from '../actions/BaseButton.vue';
import BaseDialog from './BaseDialog.vue';
import BaseField from '../forms/BaseField.vue';
import BaseTextInput from '../forms/BaseTextInput.vue';
import type { DialogSize } from './overlays.ts';

const SIZES = markRaw<DialogSize[]>(['narrow', 'wide', 'picture']);
const state = reactive<{ isOpen: boolean; isFormOpen: boolean; size: DialogSize; name: string }>({
  isOpen: false,
  isFormOpen: false,
  size: 'narrow',
  name: '',
});
</script>

<template>
  <Story title="Overlays/BaseDialog">
    <Variant title="A message">
      <BaseButton label="Open the dialog" @click="state.isOpen = true" />
      <BaseDialog v-model:open="state.isOpen" title="Delete this project?" :size="state.size" @closed="logEvent('closed', null)">
        <p>Its worktree and its branch are deleted too.</p>
        <template #footer>
          <BaseButton :label="text('common.cancel')" @click="state.isOpen = false" />
          <BaseButton :label="text('common.delete')" variant="danger-quiet" @click="state.isOpen = false" />
        </template>
      </BaseDialog>
      <template #controls>
        <HstButtonGroup v-model="state.size" title="size" :options="SIZES" />
      </template>
    </Variant>
    <Variant title="A form">
      <BaseButton label="Open the form" @click="state.isFormOpen = true" />
      <BaseDialog
        v-model:open="state.isFormOpen"
        title="New project"
        is-form
        @submit="
          logEvent('submit', state.name);
          state.isFormOpen = false;
        "
      >
        <BaseField label="Name">
          <BaseTextInput v-model="state.name" />
        </BaseField>
        <template #footer>
          <BaseButton :label="text('common.cancel')" @click="state.isFormOpen = false" />
          <BaseButton :label="text('common.save')" variant="primary" type="submit" />
        </template>
      </BaseDialog>
    </Variant>
  </Story>
</template>
