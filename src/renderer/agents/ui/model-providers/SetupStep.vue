<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import type { Text } from '#shared/i18n/text.ts';

// A step to connect a model provider, in the numbered list of its card, such as signing in with Google for Vertex AI.
// A step done shows as done, and says so to screen readers after its title, in the words of its card. The slot holds
// what the step offers, such as its button.
const { title, isDone, doneLabel } = defineProps<{ title: Text; isDone: boolean; doneLabel: Text }>();
defineSlots<{ default?(): unknown }>();
</script>

<template>
  <li :class="['setup-step', { 'is-done': isDone }]">
    <span class="setup-step-title">
      <AppText :text="title" /><span v-if="isDone" class="visually-hidden">{{ ' (' }}<AppText :text="doneLabel" />{{ ')' }}</span>
    </span>
    <slot />
  </li>
</template>
