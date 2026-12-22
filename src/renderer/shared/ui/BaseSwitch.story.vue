<script setup lang="ts">
import { reactive } from 'vue';
import BaseSwitch from './BaseSwitch.vue';

const state = reactive({
  isOn: true,
  label: 'Notifications',
  hint: 'Tell me when an agent needs an answer.',
  disabled: false,
  isWarning: false,
  isAlone: false,
});
</script>

<template>
  <Story title="Forms/BaseSwitch">
    <Variant title="Playground">
      <BaseSwitch
        v-model="state.isOn"
        :label="state.label"
        :hint="state.hint"
        :disabled="state.disabled"
        :is-warning="state.isWarning"
        :is-alone="state.isAlone"
      />
      <template #controls>
        <HstCheckbox v-model="state.isOn" title="v-model" />
        <HstText v-model="state.label" title="label" />
        <HstText v-model="state.hint" title="hint" />
        <HstCheckbox v-model="state.disabled" title="disabled" />
        <HstCheckbox v-model="state.isWarning" title="isWarning" />
        <HstCheckbox v-model="state.isAlone" title="isAlone" />
      </template>
    </Variant>
  </Story>
</template>
