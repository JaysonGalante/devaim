<script setup lang="ts">
import BaseEmptyState from './BaseEmptyState.vue';
</script>

<template>
  <Story title="Messages/BaseEmptyState">
    <Variant title="A message">
      <BaseEmptyState message="No scheduled task yet." />
    </Variant>
    <Variant title="With a hint">
      <BaseEmptyState message="No scheduled task yet." hint="A task runs an agent at the times you choose." />
    </Variant>
  </Story>
</template>
