<script setup lang="ts">
import BaseButton from '../actions/BaseButton.vue';
import BaseSubsectionHeader from './BaseSubsectionHeader.vue';
</script>

<template>
  <Story title="Layout/BaseSubsectionHeader">
    <Variant title="With a count and actions">
      <BaseSubsectionHeader title="Memories" :count="12">
        <BaseButton label="Edit" />
      </BaseSubsectionHeader>
    </Variant>
    <Variant title="A file name">
      <BaseSubsectionHeader class="mono" title="CLAUDE.md" />
    </Variant>
  </Story>
</template>
