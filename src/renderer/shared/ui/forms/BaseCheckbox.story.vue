<script setup lang="ts">
import { reactive } from 'vue';
import BaseCheckbox from './BaseCheckbox.vue';

const state = reactive({ checked: true, label: 'Open the app at login', hint: 'devaim starts hidden, in the menu bar.', disabled: false });
</script>

<template>
  <Story title="Forms/BaseCheckbox">
    <Variant title="Playground">
      <BaseCheckbox v-model="state.checked" :label="state.label" :hint="state.hint" :disabled="state.disabled" />
      <template #controls>
        <HstCheckbox v-model="state.checked" title="v-model" />
        <HstText v-model="state.label" title="label" />
        <HstText v-model="state.hint" title="hint" />
        <HstCheckbox v-model="state.disabled" title="disabled" />
      </template>
    </Variant>
  </Story>
</template>
