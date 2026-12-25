<script setup lang="ts">
import { reactive } from 'vue';
import BaseButton from '../actions/BaseButton.vue';
import BaseCard from './BaseCard.vue';
import BasePill from '../messages/BasePill.vue';

const state = reactive({ title: 'Repositories', count: 3 });
</script>

<template>
  <Story title="Layout/BaseCard">
    <Variant title="Playground">
      <BaseCard :title="state.title" :count="state.count">
        <template #actions>
          <BaseButton label="Add" />
        </template>
        <p>The content of the card.</p>
      </BaseCard>
      <template #controls>
        <HstText v-model="state.title" title="title" />
        <HstNumber v-model="state.count" title="count" />
      </template>
    </Variant>
    <Variant title="A title with a pill">
      <BaseCard>
        <template #title>Updates <BasePill label="New" tone="accent" /></template>
        <p>The content of the card.</p>
      </BaseCard>
    </Variant>
  </Story>
</template>
