<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// info tells and warning asks for attention: both are a status. danger reports a failure: an alert.
// The live region stays in the page while the message is null, with no banner in it and taking no room, so a screen
// reader announces the next message as it appears.
const { message, tone = 'info' } = defineProps<{ message: Text | string | null; tone?: 'info' | 'warning' | 'danger' }>();
defineSlots<{ actions?(): unknown }>();
</script>

<template>
  <div class="banner-region" :role="tone === 'danger' ? 'alert' : 'status'">
    <div v-if="message !== null" :class="['banner', { 'banner-danger': tone === 'danger', 'banner-inline': tone === 'warning' }]">
      <span><AppText :text="message" /></span>
      <slot name="actions" />
    </div>
  </div>
</template>
