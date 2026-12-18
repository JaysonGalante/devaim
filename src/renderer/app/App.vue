<script setup lang="ts">
import { inject } from 'vue';
import { RouterView } from 'vue-router';
import { ISLANDS } from './islands.ts';

const islands = inject(ISLANDS);
if (!islands) throw new Error('The islands are not provided: createRendererApp() provides them.');
</script>

<template>
  <RouterView />
  <Teleport v-for="island in islands.list" :key="island.id" :to="island.host">
    <component :is="island.component" v-bind="island.props" />
  </Teleport>
</template>
