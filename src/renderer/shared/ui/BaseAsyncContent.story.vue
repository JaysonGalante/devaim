<script setup lang="ts">
import { reactive } from 'vue';
import BaseAsyncContent from './BaseAsyncContent.vue';

const state = reactive({ isLoading: true, isBusy: false, hasError: false });
</script>

<template>
  <Story title="Messages/BaseAsyncContent">
    <Variant title="Playground">
      <BaseAsyncContent
        :is-loading="state.isLoading"
        :is-busy="state.isBusy"
        :error="state.hasError ? 'The list could not be read.' : null"
      >
        <p>The content, once loaded.</p>
      </BaseAsyncContent>
      <template #controls>
        <HstCheckbox v-model="state.isLoading" title="isLoading" />
        <HstCheckbox v-model="state.isBusy" title="isBusy" />
        <HstCheckbox v-model="state.hasError" title="error" />
      </template>
    </Variant>
  </Story>
</template>
