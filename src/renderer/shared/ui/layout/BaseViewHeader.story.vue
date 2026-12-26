<script setup lang="ts">
import { reactive } from 'vue';
import BaseButton from '../actions/BaseButton.vue';
import BaseLinkButton from '../actions/BaseLinkButton.vue';
import BasePill from '../messages/BasePill.vue';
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
    <Variant title="With a mark and details">
      <BaseViewHeader title="CSV import ignores the row limit">
        <template #before><BasePill label="Bug" tone="danger" /></template>
        <template #details>
          <BaseLinkButton label="#101 ↗" />
          <span class="mono">dev-101-fix-csv-import</span>
        </template>
        <template #actions>
          <BaseButton label="Move" variant="quiet" />
        </template>
      </BaseViewHeader>
    </Variant>
  </Story>
</template>
