<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import type { FigmaFrame, FigmaMockups } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { groupByPage } from '../domain/mockups.ts';

// The mockups of a Figma file, under the names of its pages. The one on screen stays in view.
const { mockups, frame } = defineProps<{ mockups: FigmaMockups | undefined; frame: FigmaFrame | undefined }>();
const emit = defineEmits<{ choose: [frame: FigmaFrame] }>();

const render = useText();
const list = useTemplateRef<HTMLElement>('list');
const pages = computed(() => groupByPage(mockups?.frames ?? []));

watch(
  () => frame?.url,
  () => list.value?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }),
  { flush: 'post' },
);
</script>

<template>
  <nav ref="list" class="mockup-thumbnails" :aria-label="render(text('dri.mockups.pagesLabel'))">
    <p v-if="mockups" class="mockup-file">{{ mockups.fileName }}</p>
    <section v-for="page in pages" :key="page.name" class="mockup-page">
      <h2 class="mockup-page-title">{{ page.name }}</h2>
      <button
        v-for="candidate in page.frames"
        :key="candidate.id"
        type="button"
        :class="['mockup-thumbnail', { 'is-selected': candidate.id === frame?.id }]"
        :aria-current="candidate.id === frame?.id || undefined"
        @click="emit('choose', candidate)"
      >
        <img v-if="candidate.imageUrl" :src="candidate.imageUrl" alt="" loading="lazy" />
        <span v-else class="mockup-missing"></span>
        <span class="mockup-thumbnail-name">{{ candidate.name }}</span>
      </button>
    </section>
  </nav>
</template>
