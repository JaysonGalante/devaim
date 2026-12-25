<script setup lang="ts">
import { type Text, text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';
import BaseErrorMessage from './BaseErrorMessage.vue';

// Content loaded from the main process: a loading line while it loads (the area is busy), the error if loading
// failed, then the content. It fits the isPending and error of a Vue Query query. Vue Query keeps the data of a
// refetch that failed: pass its error only while there is no data, or the error hides the data. isBusy marks the area
// busy while what it shows stays, such as while it is read again.
const {
  isLoading,
  isBusy,
  error = null,
  loadingText,
} = defineProps<{ isLoading: boolean; isBusy?: boolean; error?: unknown; loadingText?: Text | string }>();
defineSlots<{ default(): unknown }>();

const DEFAULT_LOADING_TEXT = text('shared.blocks.loading');
</script>

<template>
  <div :aria-busy="isLoading || isBusy || undefined">
    <p v-if="isLoading" class="muted"><AppText :text="loadingText ?? DEFAULT_LOADING_TEXT" /></p>
    <BaseErrorMessage v-else-if="error !== null && error !== undefined" :error="error" />
    <slot v-else />
  </div>
</template>
