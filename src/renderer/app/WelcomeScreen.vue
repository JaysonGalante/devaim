<script setup lang="ts">
import { useId } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import logoUrl from './logo.svg';

// What the window shows while the user has no project.
const emit = defineEmits<{ createProject: [] }>();

const titleId = useId();
</script>

<template>
  <section class="welcome" :aria-labelledby="titleId">
    <img class="welcome-logo" :src="logoUrl" alt="" />
    <h1 :id="titleId"><AppText :text="text('app.shell.name')" /></h1>
    <p class="welcome-tagline"><AppText :text="text('app.shell.tagline')" /></p>
    <p class="muted"><AppText :text="text('app.shell.intro')" /></p>
    <BaseButton :label="text('common.newProject')" variant="primary" size="regular" @click="emit('createProject')" />
  </section>
</template>
