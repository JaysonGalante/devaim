<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { ref } from 'vue';
import BaseSplitPanes from './BaseSplitPanes.vue';

const ratio = ref(0.5);
</script>

<template>
  <Story title="Layout/BaseSplitPanes">
    <Variant title="Playground">
      <div class="story-panes">
        <BaseSplitPanes v-model="ratio" @resized="logEvent('resized', $event)">
          <template #start><p>The start pane.</p></template>
          <template #end><p>The end pane.</p></template>
        </BaseSplitPanes>
      </div>
      <template #controls>
        <HstSlider v-model="ratio" title="v-model" :min="0.25" :max="0.75" :step="0.05" />
      </template>
    </Variant>
  </Story>
</template>
