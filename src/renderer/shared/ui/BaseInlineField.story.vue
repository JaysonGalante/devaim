<script setup lang="ts">
import { markRaw, ref } from 'vue';
import type { SelectOption } from './fields.ts';
import BaseInlineField from './BaseInlineField.vue';
import BaseSelect from './BaseSelect.vue';

const OPTIONS = markRaw<SelectOption<string>[]>([
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
]);
const language = ref('en');
</script>

<template>
  <Story title="Forms/BaseInlineField">
    <BaseInlineField label="Language">
      <BaseSelect v-model="language" :options="OPTIONS" />
    </BaseInlineField>
  </Story>
</template>
