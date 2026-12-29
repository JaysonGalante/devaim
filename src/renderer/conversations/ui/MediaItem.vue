<script setup lang="ts">
import { computed, inject, nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseDialog, BaseIcon, BaseLinkButton } from '#renderer/shared/ui/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { ShownMedia } from '../domain/shown-media.ts';
import { AGENT_RUN_COUNT } from './conversation-state.ts';

// A picture, a video or a sound of the conversation. A click opens a picture large. One from the web loads only once the user asks for
// it, with its address in sight: that address can carry out what the agent has read.
const { media } = defineProps<{ media: ShownMedia }>();

// More than the screen of a phone.
const TALL_RATIO = 3;
const KIND_NAMES = {
  image: text('conversations.media.image'),
  video: text('conversations.media.video'),
  audio: text('conversations.media.audio'),
} as const;

const render = useText();
const isWanted = shallowRef(media.host === null);
const isBroken = shallowRef(false);
const isLarge = shallowRef(false);
// Such as the picture of a whole page. It takes its own width, and scrolls.
const isTall = shallowRef(false);
const figure = useTemplateRef<HTMLElement>('figure');
const runCount = inject(AGENT_RUN_COUNT, null);
const name = computed((): Text | string => media.name ?? KIND_NAMES[media.kind]);
const label = computed(() => (typeof name.value === 'string' ? name.value : render(name.value)));
// The agent can make the same file again.
watch([() => media.url, () => runCount?.value], () => {
  isBroken.value = false;
});

// What the user clicked goes away, so the keyboard goes to what takes its place.
async function load(): Promise<void> {
  isWanted.value = true;
  isBroken.value = false;
  await focusFirstControl();
}

async function fail(): Promise<void> {
  const hadFocus = figure.value?.contains(document.activeElement) ?? false;
  isBroken.value = true;
  if (hadFocus) await focusFirstControl();
}

async function focusFirstControl(): Promise<void> {
  await nextTick();
  figure.value?.querySelector<HTMLElement>('button, video, audio')?.focus();
}

function measure({ target }: Event): void {
  if (target instanceof HTMLImageElement) isTall.value = target.naturalHeight > target.naturalWidth * TALL_RATIO;
}
</script>

<template>
  <figure
    ref="figure"
    class="media"
    :class="{ 'is-video': media.kind === 'video', 'is-audio': media.kind === 'audio', 'is-noted': !isWanted || isBroken }"
  >
    <div v-if="!isWanted" class="media-note">
      <span class="media-address mono">{{ media.url }}</span>
      <BaseLinkButton class="media-load" :label="text('conversations.media.showFromWeb', { host: media.host ?? '' })" @click="load" />
    </div>
    <div v-else-if="isBroken" class="media-note">
      <span class="media-name"><BaseIcon name="warning" /><AppText :text="text('conversations.media.failed', { name: label })" /></span>
      <BaseLinkButton
        class="media-load"
        :label="text('conversations.media.retry')"
        :aria-label="text('conversations.media.retryLabel', { name: label })"
        @click="load"
      />
    </div>
    <template v-else>
      <button
        v-if="media.kind === 'image'"
        type="button"
        class="media-button"
        :aria-label="render(text('conversations.media.enlarge', { name: label }))"
        @click="isLarge = true"
      >
        <img class="media-picture" :src="media.url" alt="" loading="lazy" referrerpolicy="no-referrer" @error="fail" />
      </button>
      <video
        v-else-if="media.kind === 'video'"
        class="media-player"
        :src="media.url"
        :aria-label="label"
        controls
        preload="metadata"
        @error="fail"
      />
      <audio v-else class="media-player" :src="media.url" :aria-label="label" controls preload="metadata" @error="fail" />
      <figcaption class="media-name muted" :title="label">{{ label }}</figcaption>
    </template>
    <BaseDialog v-model:open="isLarge" :title="name" size="picture">
      <img class="media-large" :class="{ 'is-tall': isTall }" :src="media.url" :alt="label" referrerpolicy="no-referrer" @load="measure" />
      <template #footer>
        <BaseButton :label="text('common.close')" size="regular" @click="isLarge = false" />
      </template>
    </BaseDialog>
  </figure>
</template>

<style scoped lang="scss">
// Each kind has its height before it loads, so that the conversation does not move as it comes.
.media {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  width: 240px;
  max-width: 100%;
  margin: 0;
}

.media.is-video,
.media.is-noted {
  width: 480px;
}

.media.is-audio {
  width: 320px;
}

.media-button {
  height: 150px;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-code);
  cursor: zoom-in;
}

.media-picture {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: scale-down;
}

.is-video .media-player {
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: var(--radius-md);
  background: var(--bg-code);
}

.is-audio .media-player {
  width: 100%;
  height: 40px;
}

.media-name {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  overflow: hidden;
  font-size: var(--font-size-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.media-note {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
  padding: var(--space-2) var(--space-2-5);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  font-size: var(--font-size-xs);
}

// All of it shows: the user reads where it goes before they ask for it.
.media-address {
  overflow-wrap: anywhere;
}

.media-note .media-name {
  overflow-wrap: anywhere;
  white-space: normal;
}

// The name of a site can be long, and its end tells whose it is.
.media-load {
  max-width: 100%;
  overflow-wrap: anywhere;
  text-align: start;
  white-space: normal;
}

.media-large {
  display: block;
  max-width: 100%;
  // The title and the button stay in sight.
  max-height: calc(100vh - 200px);
  margin: 0 auto;
}

.media-large.is-tall {
  max-height: none;
}
</style>
