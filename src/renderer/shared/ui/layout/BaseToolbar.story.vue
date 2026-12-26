<script setup lang="ts">
import { ref } from 'vue';
import BaseIconButton from '../actions/BaseIconButton.vue';
import BaseSegmentedControl from '../forms/BaseSegmentedControl.vue';
import BaseToolbar from './BaseToolbar.vue';

const view = ref<'list' | 'board' | null>('list');
</script>

<template>
  <Story title="Layout/BaseToolbar">
    <Variant title="A title and actions">
      <BaseToolbar title="Projects">
        <BaseIconButton icon="collapse-all" label="Collapse all" />
        <BaseIconButton icon="plus" label="New project" />
      </BaseToolbar>
    </Variant>
    <Variant title="A control in place of the title">
      <BaseToolbar>
        <template #title>
          <BaseSegmentedControl
            v-model="view"
            label="View"
            :options="[
              { value: 'list', label: 'List' },
              { value: 'board', label: 'Board' },
            ]"
          />
        </template>
        <BaseIconButton icon="plus" label="New project" />
      </BaseToolbar>
    </Variant>
  </Story>
</template>
