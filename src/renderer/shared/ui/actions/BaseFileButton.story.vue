<script setup lang="ts">
import { logEvent } from 'histoire/client';
import BaseFileButton from './BaseFileButton.vue';

function logFiles(files: File[]): void {
  logEvent('pick', { names: files.map(({ name }) => name) });
}
</script>

<template>
  <Story title="Actions/BaseFileButton">
    <Variant title="Default">
      <BaseFileButton label="Attach" icon="paperclip" @pick="logFiles" />
    </Variant>
  </Story>
</template>
