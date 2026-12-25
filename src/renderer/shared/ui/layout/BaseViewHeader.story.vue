<script setup lang="ts">
import { reactive } from 'vue';
import BaseButton from '../actions/BaseButton.vue';
import BaseViewHeader from './BaseViewHeader.vue';

const state = reactive({ title: 'Scheduled tasks', description: 'Agents that run at the times you choose.' });
</script>

<template>
  <Story title="Layout/BaseViewHeader">
    <Variant title="Playground">
      <BaseViewHeader :title="state.title" :description="state.description">
        <template #actions>
          <BaseButton label="New task" variant="primary" />
        </template>
      </BaseViewHeader>
      <template #controls>
        <HstText v-model="state.title" title="title" />
        <HstText v-model="state.description" title="description" />
      </template>
    </Variant>
  </Story>
</template>
