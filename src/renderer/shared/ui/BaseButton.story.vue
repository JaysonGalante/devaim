<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { markRaw, reactive } from 'vue';
import { text } from '#shared/i18n/text.ts';
import BaseButton from './BaseButton.vue';
import type { ButtonSize, ButtonVariant } from './buttons.ts';

const VARIANTS = markRaw<ButtonVariant[]>(['default', 'primary', 'quiet', 'danger-quiet']);
const SIZES = markRaw<ButtonSize[]>(['small', 'regular']);

const state = reactive<{ label: string; variant: ButtonVariant; size: ButtonSize; isBusy: boolean }>({
  label: 'Save',
  variant: 'primary',
  size: 'regular',
  isBusy: false,
});
</script>

<template>
  <Story title="Actions/BaseButton">
    <Variant title="Playground">
      <BaseButton
        :label="state.label"
        :variant="state.variant"
        :size="state.size"
        :is-busy="state.isBusy"
        @click="logEvent('click', $event)"
      />
      <template #controls>
        <HstText v-model="state.label" title="label" />
        <HstSelect v-model="state.variant" title="variant" :options="VARIANTS" />
        <HstButtonGroup v-model="state.size" title="size" :options="SIZES" />
        <HstCheckbox v-model="state.isBusy" title="isBusy" />
      </template>
    </Variant>
    <Variant title="Variants">
      <div class="story-row">
        <BaseButton v-for="variant in VARIANTS" :key="variant" :label="text('common.save')" :variant="variant" />
      </div>
    </Variant>
    <Variant title="Sizes">
      <div class="story-row">
        <BaseButton v-for="size in SIZES" :key="size" :label="text('common.save')" :size="size" variant="primary" />
      </div>
    </Variant>
    <Variant title="Busy">
      <BaseButton :label="text('common.save')" variant="primary" is-busy />
    </Variant>
  </Story>
</template>
