<script setup lang="ts">
import { markRaw, reactive } from 'vue';
import BaseTextInput from './BaseTextInput.vue';

const TYPES = markRaw(['text', 'password', 'url', 'search', 'email', 'time', 'datetime-local'] as const);
const state = reactive<{
  value: string;
  type: (typeof TYPES)[number];
  label: string;
  placeholder: string;
  isInvalid: boolean;
  isNarrow: boolean;
}>({
  value: '',
  type: 'text',
  label: 'Name',
  placeholder: 'My project',
  isInvalid: false,
  isNarrow: false,
});
</script>

<template>
  <Story title="Forms/BaseTextInput">
    <Variant title="Playground">
      <BaseTextInput
        v-model="state.value"
        :type="state.type"
        :label="state.label"
        :placeholder="state.placeholder"
        :is-invalid="state.isInvalid"
        :is-narrow="state.isNarrow"
      />
      <template #controls>
        <HstText v-model="state.value" title="v-model" />
        <HstSelect v-model="state.type" title="type" :options="TYPES" />
        <HstText v-model="state.label" title="label" />
        <HstText v-model="state.placeholder" title="placeholder" />
        <HstCheckbox v-model="state.isInvalid" title="isInvalid" />
        <HstCheckbox v-model="state.isNarrow" title="isNarrow" />
      </template>
    </Variant>
  </Story>
</template>
