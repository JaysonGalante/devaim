<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { computed, markRaw, reactive } from 'vue';
import { text } from '#shared/i18n/text.ts';
import BaseButton from '../actions/BaseButton.vue';
import BaseIcon from '../layout/BaseIcon.vue';
import BaseStepDialog from './BaseStepDialog.vue';
import type { KeyHint } from './overlays.ts';

const HINTS = markRaw<KeyHint[]>([{ keys: '↑↓', label: 'Navigate' }]);
const state = reactive({ isOpen: false, step: 1, isBusy: false });
const isLast = computed(() => state.step === 2);

function open(): void {
  state.step = 1;
  state.isOpen = true;
}

function submit(): void {
  if (isLast.value) state.isOpen = false;
  else state.step = 2;
}
</script>

<template>
  <Story title="Overlays/BaseStepDialog">
    <Variant title="Two steps">
      <BaseButton label="Open the dialog" @click="open" />
      <BaseStepDialog
        v-model:open="state.isOpen"
        title="New project"
        :step="state.step"
        :step-count="2"
        :key-hints="HINTS"
        :is-busy="state.isBusy"
        @back="state.step = 1"
        @submit="submit"
        @closed="logEvent('closed', null)"
      >
        <template v-if="isLast" #heading>What the user chose</template>
        <p>The content of the step {{ state.step }}.</p>
        <template #footer>
          <BaseButton :label="text('common.cancel')" size="regular" @click="state.isOpen = false" />
          <BaseButton :label="isLast ? 'Create' : 'Continue'" variant="primary" size="regular" type="submit">
            <template #after><BaseIcon :name="isLast ? 'enter' : 'arrow-right'" /></template>
          </BaseButton>
        </template>
      </BaseStepDialog>
      <template #controls>
        <HstCheckbox v-model="state.isBusy" title="isBusy" />
      </template>
    </Variant>
  </Story>
</template>
