<script setup lang="ts">
import { computed } from 'vue';
import type { ScreenShow, Selection } from './selection.ts';

// A screen of the shell, drawn the first time that it shows, then kept in the page, hidden, while another one does: its
// terminals go on, and its forms keep what they hold. Its slot gets whether the user sees it, and its last show, which
// stays the same while it is hidden.
const { selection, current } = defineProps<{ selection: Selection; current: ScreenShow }>();
defineSlots<{ default(props: { isShown: boolean; lastShow: ScreenShow }): unknown }>();

const isShown = computed(() => current.selection === selection);
const lastShow = computed<ScreenShow | null>((last) => (isShown.value ? current : (last ?? null)));
</script>

<template>
  <div v-if="lastShow" class="kept-screen" :hidden="!isShown"><slot :is-shown="isShown" :last-show="lastShow" /></div>
</template>
