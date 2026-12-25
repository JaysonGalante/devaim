<script setup lang="ts">
import { reactive } from 'vue';
import BasePill from '../messages/BasePill.vue';
import BaseSwitch from './BaseSwitch.vue';

const state = reactive({
  isOn: true,
  label: 'Notifications',
  hint: 'Tell me when an agent needs an answer.',
  disabled: false,
  isWarning: false,
  isListed: false,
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
        :is-listed="state.isListed"
        :is-alone="state.isAlone"
      />
      <template #controls>
        <HstCheckbox v-model="state.isOn" title="v-model" />
        <HstText v-model="state.label" title="label" />
        <HstText v-model="state.hint" title="hint" />
        <HstCheckbox v-model="state.disabled" title="disabled" />
        <HstCheckbox v-model="state.isWarning" title="isWarning" />
        <HstCheckbox v-model="state.isListed" title="isListed" />
        <HstCheckbox v-model="state.isAlone" title="isAlone" />
      </template>
    </Variant>
    <Variant title="Lines of a list">
      <ul class="connector-list">
        <li v-for="name in ['GitHub CLI', 'HTTP requests (curl)']" :key="name">
          <BaseSwitch :model-value="true" :label="name" hint="Command line" is-listed>
            <template #before><BasePill label="CLI" /></template>
          </BaseSwitch>
        </li>
      </ul>
    </Variant>
  </Story>
</template>
