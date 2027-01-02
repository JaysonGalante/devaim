<!-- An image of the docs. A click zooms it, Esc closes the zoom, and the browser gives the focus back to the image, as
it does for any modal dialog. The help screenshots of annotations.ts get numbered markers. Tab reaches each one. -->
<!-- A note opens on hover, on focus, and on a click or a tap. It stays open while the pointer is on its number or on
the note, and Esc closes it from anywhere. The notes are also listed under the image: a narrow screen shows only them. -->
<script setup lang="ts">
import { useData } from 'vitepress';
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { ANNOTATIONS, splitNote } from '../../../annotations.ts';
import type { Language } from '../../../scripts/content-map.ts';
import { SITE_TEXTS } from '../../../scripts/site-texts.ts';

const props = defineProps<{ src: string; alt: string; markers?: string; eager?: boolean }>();

const { lang } = useData();
const language = computed<Language>(() => (lang.value.startsWith('fr') ? 'fr' : 'en'));
const words = computed(() => SITE_TEXTS[language.value]);
const notes = computed(() => (props.markers === undefined ? [] : (ANNOTATIONS[props.markers] ?? [])));
const id = useId();
const hovered = ref<number | null>(null);
const focused = ref<number | null>(null);
const clicked = ref<number | null>(null);
const isDismissed = ref(false);
const shownNote = computed(() => (isDismissed.value ? null : (hovered.value ?? clicked.value ?? focused.value)));
const isMounted = ref(false);
const dialog = ref<HTMLDialogElement | null>(null);

// A new hover, focus or click shows a note again after Esc. A pointer that leaves does not.
watch([hovered, focused, clicked], (values, previous) => {
  if (values.some((value, index) => value !== null && value !== previous[index])) isDismissed.value = false;
});

function closeOnEscape(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || shownNote.value === null) return;
  isDismissed.value = true;
  clicked.value = null;
}

function blur(index: number): void {
  focused.value = null;
  if (clicked.value === index) clicked.value = null;
}

function placeOf(index: number): { left: string; top: string } {
  const marker = notes.value[index];
  const place = marker?.at?.[language.value] ?? marker;
  return { left: `${String(place?.x ?? 0)}%`, top: `${String(place?.y ?? 0)}%` };
}

onMounted(() => {
  isMounted.value = true;
  document.addEventListener('keydown', closeOnEscape);
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', closeOnEscape);
});

function openZoom(): void {
  dialog.value?.showModal();
}

function closeOnBackdrop(event: MouseEvent): void {
  if (event.target === dialog.value) dialog.value?.close();
}
</script>

<template>
  <span class="doc-image">
    <span class="doc-image__frame">
      <button type="button" class="doc-image__zoom" :aria-label="`${words.zoom}: ${alt}`" @click="openZoom">
        <img :src="src" :alt="alt" :loading="eager ? 'eager' : 'lazy'" decoding="async" />
      </button>
      <span
        v-for="(marker, index) in notes"
        :key="index"
        class="doc-image__marker"
        :class="{ 'doc-image__marker--open': shownNote === index }"
        :style="placeOf(index)"
        @mouseenter="hovered = index"
        @mouseleave="hovered = null"
      >
        <button
          type="button"
          class="doc-image__number"
          :aria-describedby="`${id}-note-${index}`"
          @focus="focused = index"
          @blur="blur(index)"
          @click="clicked = index"
        >
          {{ index + 1 }}
        </button>
        <span
          v-show="shownNote === index"
          class="doc-image__tip"
          :class="{ 'doc-image__tip--left': (marker.at?.[language]?.x ?? marker.x) > 50 }"
          aria-hidden="true"
        >
          <span class="doc-image__bubble"
            ><component
              :is="part.isName ? 'strong' : 'span'"
              v-for="(part, partIndex) in splitNote(marker.note[language])"
              :key="partIndex"
              >{{ part.text }}</component
            ></span
          >
        </span>
      </span>
    </span>
    <span v-if="notes.length > 0" class="doc-image__notes" role="list" :aria-label="words.notes">
      <span v-for="(marker, index) in notes" :id="`${id}-note-${index}`" :key="index" class="doc-image__note" role="listitem">
        <span class="doc-image__note-number" aria-hidden="true">{{ index + 1 }}</span>
        <span
          ><component
            :is="part.isName ? 'strong' : 'span'"
            v-for="(part, partIndex) in splitNote(marker.note[language])"
            :key="partIndex"
            >{{ part.text }}</component
          ></span
        >
      </span>
    </span>
  </span>
  <Teleport v-if="isMounted" to="body">
    <dialog ref="dialog" class="doc-image__dialog" :aria-label="alt" @click="closeOnBackdrop">
      <form method="dialog" class="doc-image__close">
        <button type="submit">{{ words.close }} <kbd>Esc</kbd></button>
      </form>
      <img :src="src" :alt="alt" />
    </dialog>
  </Teleport>
</template>
