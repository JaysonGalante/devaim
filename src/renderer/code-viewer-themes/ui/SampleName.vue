<script setup lang="ts">
import { LanguageDot, nameCodeLanguage } from '#renderer/shared/widgets/index.ts';
import type { CodeSample } from '../domain/samples.ts';

// The name of a sample, after the dot of its language: a framework has the one of the language that it is for.
const { sample, isChosen } = defineProps<{ sample: CodeSample; isChosen?: boolean }>();
</script>

<template>
  <span :class="['sample-name', { 'is-chosen': isChosen }]">
    <LanguageDot :language="nameCodeLanguage(sample.path) ?? sample.name" />
    {{ sample.name }}
  </span>
</template>

<style scoped lang="scss">
.sample-name {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.is-chosen {
  font-weight: var(--font-weight-semibold);
}
</style>
