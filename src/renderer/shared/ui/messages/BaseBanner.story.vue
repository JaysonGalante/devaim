<script setup lang="ts">
import { markRaw, reactive } from 'vue';
import BaseBanner from './BaseBanner.vue';
import BaseButton from '../actions/BaseButton.vue';

const TONES = markRaw(['info', 'warning', 'danger'] as const);
const state = reactive<{ message: string; tone: (typeof TONES)[number] }>({ message: 'A new version is ready to install.', tone: 'info' });
</script>

<template>
  <Story title="Messages/BaseBanner">
    <Variant title="Playground">
      <BaseBanner :message="state.message" :tone="state.tone">
        <template #actions>
          <BaseButton label="Restart" variant="primary" />
        </template>
      </BaseBanner>
      <template #controls>
        <HstText v-model="state.message" title="message" />
        <HstButtonGroup v-model="state.tone" title="tone" :options="TONES" />
      </template>
    </Variant>
    <Variant title="Tones">
      <div class="story-stack">
        <BaseBanner v-for="tone in TONES" :key="tone" :message="`The ${tone} tone.`" :tone="tone" />
      </div>
    </Variant>
  </Story>
</template>
