<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// What happened, then what the user can do about it, in the warning box, such as why a Confluence page cannot be pushed.
// The actions slot holds the buttons that do it. Like BaseWarningText, it is part of what a screen shows: a screen reader
// reads it with the rest, and does not announce it.
const { title, message } = defineProps<{ title: Text | string; message: Text | string }>();
defineSlots<{ actions?(): unknown }>();
</script>

<template>
  <div class="banner banner-inline warning-card">
    <div>
      <p class="status-strong"><AppText :text="title" /></p>
      <p><AppText :text="message" /></p>
    </div>
    <slot name="actions" />
  </div>
</template>
