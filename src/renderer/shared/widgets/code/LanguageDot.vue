<script setup lang="ts">
import { computed } from 'vue';
import { LANGUAGE_COLORS } from './language-colors.ts';

// A dot in the color of a language, beside its name, as on GitHub. The name says the language: the dot alone tells nothing, neither to
// the eye nor to a screen reader. It is grey for a language that has no color there.
const { language } = defineProps<{ language: string }>();

const color = computed(() => LANGUAGE_COLORS[language] ?? 'var(--text-muted)');
</script>

<template>
  <span class="language-dot" :style="{ backgroundColor: color }" aria-hidden="true"></span>
</template>

<style scoped lang="scss">
// Its ring keeps a dark dot in sight on a dark theme, such as the one of JSON.
.language-dot {
  flex: none;
  width: var(--space-2);
  height: var(--space-2);
  border-radius: var(--radius-full);
  box-shadow: 0 0 0 var(--border-width-thin) var(--border-input);
}
</style>
