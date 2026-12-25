<script setup lang="ts">
import { computed } from 'vue';
import { ICONS, type IconName, type IconShape } from '../icons.ts';

const { name } = defineProps<{ name: IconName }>();

const shapes = computed((): readonly IconShape[] => ICONS[name]);
</script>

<template>
  <span class="icon" aria-hidden="true">
    <svg viewBox="0 0 16 16" focusable="false">
      <template v-for="(shape, index) in shapes" :key="index">
        <path
          v-if="'line' in shape"
          :d="shape.line"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        <circle v-else :cx="shape.dot[0]" :cy="shape.dot[1]" :r="shape.dot[2]" fill="currentColor" />
      </template>
    </svg>
  </span>
</template>
