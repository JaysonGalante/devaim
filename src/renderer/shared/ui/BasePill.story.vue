<script setup lang="ts">
import { markRaw, reactive } from 'vue';
import BasePill from './BasePill.vue';
import type { Tone } from './tones.ts';

const TONES = markRaw<Tone[]>(['neutral', 'accent', 'success', 'warning', 'danger']);
const state = reactive<{ label: string; tone: Tone }>({ label: 'Running', tone: 'success' });
</script>

<template>
  <Story title="Messages/BasePill">
    <Variant title="Playground">
      <BasePill :label="state.label" :tone="state.tone" />
      <template #controls>
        <HstText v-model="state.label" title="label" />
        <HstSelect v-model="state.tone" title="tone" :options="TONES" />
      </template>
    </Variant>
    <Variant title="Tones">
      <div class="story-row">
        <BasePill v-for="tone in TONES" :key="tone" :label="tone" :tone="tone" />
        <BasePill label="no tone" />
      </div>
    </Variant>
  </Story>
</template>
