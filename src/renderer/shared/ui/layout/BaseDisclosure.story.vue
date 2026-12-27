<script setup lang="ts">
import BaseDisclosure from './BaseDisclosure.vue';
</script>

<template>
  <Story title="Layout/BaseDisclosure">
    <Variant title="A line and its details">
      <BaseDisclosure>
        <template #summary>Read 2 files</template>
        <p>limits.ts, csv-import.ts</p>
      </BaseDisclosure>
    </Variant>
  </Story>
</template>
