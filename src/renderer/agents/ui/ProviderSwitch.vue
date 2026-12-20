<script setup lang="ts">
import { useTemplateRef, watch } from 'vue';
import { BaseSwitch, type SwitchHandle } from '#renderer/shared/ui/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';

// The switch that turns a model provider on or off, such as Ollama in Settings → Local models, named "Use <provider>".
// It cannot be pressed while its change is saved, which takes the focus from it: it takes the focus back once the save
// ends, saved or not, as the old switch did.
const { provider, isSaving } = defineProps<{ provider: Text | string; isSaving: boolean }>();
const isOn = defineModel<boolean>({ required: true });

const toggle = useTemplateRef<SwitchHandle>('toggle');
watch(
  () => isSaving,
  (saving, wasSaving) => {
    if (wasSaving && !saving) toggle.value?.focus();
  },
  { flush: 'post' },
);
</script>

<template>
  <BaseSwitch ref="toggle" v-model="isOn" :label="text('settings.providers.useProvider', { provider })" is-alone :disabled="isSaving" />
</template>
