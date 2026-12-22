<script setup lang="ts">
import { ref } from 'vue';
import BaseCheckbox from './BaseCheckbox.vue';
import BaseFieldset from './BaseFieldset.vue';

const isDaily = ref(true);
const isWeekly = ref(false);
</script>

<template>
  <Story title="Forms/BaseFieldset">
    <BaseFieldset legend="Reports" hint="When devaim sends a summary.">
      <BaseCheckbox v-model="isDaily" label="Every day" />
      <BaseCheckbox v-model="isWeekly" label="Every week" />
    </BaseFieldset>
  </Story>
</template>
