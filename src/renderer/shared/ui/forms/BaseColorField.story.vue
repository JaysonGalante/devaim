<script setup lang="ts">
import { reactive, ref } from 'vue';
import BaseColorField from './BaseColorField.vue';

const color = ref('#bb9af7');
const tint = ref('rgba(158, 206, 106, 0.15)');
const state = reactive({ hint: '' });
</script>

<template>
  <Story title="Forms/BaseColorField">
    <Variant title="Playground">
      <BaseColorField v-model="color" label="Keyword" :hint="state.hint || undefined" />
      <template #controls><HstText v-model="state.hint" title="hint" /></template>
    </Variant>
    <Variant title="A translucent color">
      <BaseColorField v-model="tint" label="Added lines" />
    </Variant>
    <Variant title="With another color on show">
      <BaseColorField v-model="color" label="Comment" hint="Shown as #c4a7ff" />
    </Variant>
  </Story>
</template>
