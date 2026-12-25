<script setup lang="ts">
import BaseIconButton from '../actions/BaseIconButton.vue';
import BaseToolbar from './BaseToolbar.vue';
</script>

<template>
  <Story title="Layout/BaseToolbar">
    <BaseToolbar title="Projects">
      <BaseIconButton icon="collapse-all" label="Collapse all" />
      <BaseIconButton icon="plus" label="New project" />
    </BaseToolbar>
  </Story>
</template>
