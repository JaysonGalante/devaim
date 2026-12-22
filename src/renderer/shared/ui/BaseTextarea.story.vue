<script setup lang="ts">
import { reactive } from 'vue';
import BaseTextarea from './BaseTextarea.vue';

const state = reactive({ value: '', label: 'Prompt', placeholder: 'What should the agent do?' });
</script>

<template>
  <Story title="Forms/BaseTextarea">
    <Variant title="Playground">
      <BaseTextarea v-model="state.value" :label="state.label" :placeholder="state.placeholder" />
      <template #controls>
        <HstTextarea v-model="state.value" title="v-model" />
        <HstText v-model="state.label" title="label" />
        <HstText v-model="state.placeholder" title="placeholder" />
      </template>
    </Variant>
  </Story>
</template>
