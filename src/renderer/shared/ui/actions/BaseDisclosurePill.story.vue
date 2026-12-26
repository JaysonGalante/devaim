<script setup lang="ts">
import { reactive } from 'vue';
import BaseDisclosurePill from './BaseDisclosurePill.vue';

const state = reactive({ isOpen: false, isMoreOpen: false, label: 'dev-101-fix-csv-import', isQuiet: false, hasProblem: false });
</script>

<template>
  <Story title="Actions/BaseDisclosurePill">
    <Variant title="Playground">
      <BaseDisclosurePill
        :label="state.label"
        :aria-label="`Branch: ${state.label}`"
        icon="branch"
        panel-id="branch-panel"
        :is-open="state.isOpen"
        :is-quiet="state.isQuiet"
        :problem="state.hasProblem ? { raw: 'Pick a branch other than dev.' } : null"
        @click="state.isOpen = !state.isOpen"
      />
      <p v-if="state.isOpen" id="branch-panel">The screen draws the panel.</p>
      <template #controls>
        <HstText v-model="state.label" title="label" />
        <HstCheckbox v-model="state.isQuiet" title="isQuiet" />
        <HstCheckbox v-model="state.hasProblem" title="problem" />
      </template>
    </Variant>
    <Variant title="Quiet, for what is rarely changed">
      <BaseDisclosurePill
        label="More"
        panel-id="more-panel"
        :is-open="state.isMoreOpen"
        is-quiet
        @click="state.isMoreOpen = !state.isMoreOpen"
      />
      <p v-if="state.isMoreOpen" id="more-panel">The screen draws the panel.</p>
    </Variant>
  </Story>
</template>
