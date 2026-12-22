<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { reactive } from 'vue';
import BaseLinkButton from './BaseLinkButton.vue';

const state = reactive({ label: 'Open the guide' });
</script>

<template>
  <Story title="Actions/BaseLinkButton">
    <Variant title="A button that reads as a link">
      <BaseLinkButton :label="state.label" @click="logEvent('click', $event)" />
      <template #controls>
        <HstText v-model="state.label" title="label" />
      </template>
    </Variant>
    <Variant title="A link, with href">
      <BaseLinkButton label="The top of this story" href="#top" />
    </Variant>
  </Story>
</template>
