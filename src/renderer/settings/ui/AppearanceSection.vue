<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseRadioGroup, BaseStatusMessage, type SelectOption } from '#renderer/shared/ui/index.ts';
import { THEMES, type Theme } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { type MessageKey, text } from '#shared/i18n/text.ts';

// Settings → Appearance: the theme of the app, among System, Dark and Light, and why the last choice was not saved.
const { error } = defineProps<{ error: Error | null }>();
const theme = defineModel<Theme>({ required: true });

const THEME_LABELS: Record<Theme, MessageKey> = {
  system: 'settings.appearance.system',
  dark: 'settings.appearance.dark',
  light: 'settings.appearance.light',
};
const options: SelectOption<Theme>[] = THEMES.map((value) => ({ value, label: text(THEME_LABELS[value]) }));
</script>

<template>
  <div class="settings-section">
    <h2 class="settings-section-title"><AppText :text="text('settings.appearance.title')" /></h2>
    <BaseRadioGroup
      v-model="theme"
      :legend="text('settings.appearance.theme')"
      :hint="text('settings.appearance.systemHint')"
      :options="options"
    />
    <BaseStatusMessage :message="error === null ? null : describeError(error)" is-small />
  </div>
</template>
