<script setup lang="ts">
import { shallowRef } from 'vue';
import BaseIcon from './BaseIcon.vue';

// A line that unfolds to its details, such as what a tool of the agent gave. The summary slot is the line. The details are
// drawn while they show only, as they can be long.
defineSlots<{ summary(): unknown; default(): unknown }>();

const isOpen = shallowRef(false);

function follow(event: Event): void {
  isOpen.value = (event.target as HTMLDetailsElement).open;
}
</script>

<template>
  <details class="disclosure" @toggle.self="follow">
    <summary class="disclosure-summary"><BaseIcon class="disclosure-mark" name="chevron" /><slot name="summary" /></summary>
    <div v-if="isOpen" class="disclosure-details"><slot /></div>
  </details>
</template>
