<script setup lang="ts">
import { reactive } from 'vue';
import BaseTextarea from './BaseTextarea.vue';

const state = reactive({ value: '', label: 'Prompt', placeholder: 'What should the agent do?', isGrowing: false });
</script>

<template>
  <Story title="Forms/BaseTextarea">
    <Variant title="Playground">
      <BaseTextarea v-model="state.value" :label="state.label" :placeholder="state.placeholder" :is-growing="state.isGrowing" />
      <template #controls>
        <HstTextarea v-model="state.value" title="v-model" />
        <HstText v-model="state.label" title="label" />
        <HstText v-model="state.placeholder" title="placeholder" />
        <HstCheckbox v-model="state.isGrowing" title="isGrowing" />
      </template>
    </Variant>
  </Story>
</template>
