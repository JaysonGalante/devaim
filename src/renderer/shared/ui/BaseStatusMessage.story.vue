<script setup lang="ts">
import { reactive } from 'vue';
import BaseStatusMessage from './BaseStatusMessage.vue';

const state = reactive({ message: 'Saved.', isSmall: false, isStrong: false, isError: false, isVisuallyHidden: false });
</script>

<template>
  <Story title="Messages/BaseStatusMessage">
    <Variant title="Playground">
      <BaseStatusMessage
        :message="state.message"
        :is-small="state.isSmall"
        :is-strong="state.isStrong"
        :is-error="state.isError"
        :is-visually-hidden="state.isVisuallyHidden"
      />
      <template #controls>
        <HstText v-model="state.message" title="message" />
        <HstCheckbox v-model="state.isSmall" title="isSmall" />
        <HstCheckbox v-model="state.isStrong" title="isStrong" />
        <HstCheckbox v-model="state.isError" title="isError" />
        <HstCheckbox v-model="state.isVisuallyHidden" title="isVisuallyHidden" />
      </template>
    </Variant>
  </Story>
</template>
