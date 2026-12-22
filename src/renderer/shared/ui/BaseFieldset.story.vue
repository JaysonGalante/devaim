<script setup lang="ts">
import { ref } from 'vue';
import BaseCheckbox from './BaseCheckbox.vue';
import BaseFieldset from './BaseFieldset.vue';
import BaseInlineField from './BaseInlineField.vue';
import BaseTextInput from './BaseTextInput.vue';

const isDaily = ref(true);
const isWeekly = ref(false);
const effort = ref('High');
</script>

<template>
  <Story title="Forms/BaseFieldset">
    <Variant title="Options under a legend">
      <BaseFieldset legend="Reports" hint="When devaim sends a summary.">
        <BaseCheckbox v-model="isDaily" label="Every day" />
        <BaseCheckbox v-model="isWeekly" label="Every week" />
      </BaseFieldset>
    </Variant>
    <Variant title="With the gap of a field under the legend">
      <BaseFieldset legend="Agent" is-spaced>
        <BaseInlineField label="Effort"><BaseTextInput v-model="effort" is-narrow /></BaseInlineField>
      </BaseFieldset>
    </Variant>
  </Story>
</template>
