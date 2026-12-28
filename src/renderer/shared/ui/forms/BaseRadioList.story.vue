<script setup lang="ts">
import { markRaw, ref } from 'vue';
import BaseRadioList from './BaseRadioList.vue';
import type { RadioListGroup } from './fields.ts';

const NAMES = ['Dracula', 'GitHub Dark', 'Nord', 'One Dark Pro', 'Solarized Dark', 'Tokyo Night', 'Vitesse Dark'];
const GROUPS = markRaw<RadioListGroup<string>[]>([
  { id: 'auto', options: [{ value: 'auto', label: 'Auto' }] },
  { id: 'built-in', label: 'Built-in (7)', options: NAMES.map((name) => ({ value: name, label: name })) },
]);
const theme = ref('Tokyo Night');
</script>

<template>
  <Story title="Forms/BaseRadioList">
    <Variant title="In groups, with the end of each line">
      <BaseRadioList v-model="theme" label="Themes" :groups="GROUPS">
        <template #after="{ value }"
          ><span aria-hidden="true">{{ value.length }}</span></template
        >
      </BaseRadioList>
    </Variant>
    <Variant title="In a small height, open on the option chosen">
      <BaseRadioList v-model="theme" label="Themes" :groups="GROUPS" :style="{ height: '120px' }" />
    </Variant>
  </Story>
</template>
