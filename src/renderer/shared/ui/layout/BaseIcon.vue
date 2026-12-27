<script setup lang="ts">
import { ICONS, type IconName } from '../icons.ts';

const { name } = defineProps<{ name: IconName }>();
</script>

<template>
  <span class="icon" aria-hidden="true">
    <component :is="ICONS[name]" focusable="false" />
  </span>
</template>
