<script setup lang="ts" generic="Id extends string">
import { computed, shallowReactive, useTemplateRef, watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import type { SectionedLayoutHandle, ViewPart } from './layouts.ts';

// A view split into sections, such as Settings: the header slot, a navigation on the left, and the content of the
// section that v-model holds, from the slot of its id; an unknown id selects the first section, and no section is
// named header. A section is created the first time it is chosen, and kept while hidden, so it keeps its state. The
// content scrolls back to the top on a new section. A focusable content is a region named after its section, which
// the keyboard can scroll, as in Help.
// show reports each time a section shows: on mount, when the user picks a section, the selected one included, and
// when the screen changes the model. focusSection() gives the focus to the name of a section in the navigation.
const { sections, navLabel, isContentFocusable } = defineProps<{
  sections: readonly ViewPart<Id>[];
  navLabel: Text | string;
  isContentFocusable?: boolean;
}>();
const emit = defineEmits<{ show: [sectionId: Id] }>();
defineSlots<{ header?(): unknown } & { [SectionId in Id]?: () => unknown }>();
const selected = defineModel<Id>({ required: true });

const render = useText();
const content = useTemplateRef<HTMLDivElement>('content');
const opened = shallowReactive(new Set<Id>());
const buttons = new Map<string, HTMLButtonElement>();
const current = computed(() => sections.find((section) => section.id === selected.value) ?? sections[0]);

watch(
  () => current.value?.id,
  (sectionId) => {
    if (sectionId === undefined) return;
    opened.add(sectionId);
    emit('show', sectionId);
  },
  { immediate: true },
);
watch(
  () => current.value?.id,
  () => {
    if (content.value) content.value.scrollTop = 0;
  },
  { flush: 'post' },
);

function keepButton(section: ViewPart<Id>, element: unknown): void {
  if (element instanceof HTMLButtonElement) buttons.set(section.id, element);
  else buttons.delete(section.id);
}

function select(section: ViewPart<Id>): void {
  if (section.id === current.value?.id) emit('show', section.id);
  else selected.value = section.id;
}

defineExpose({
  focusSection(sectionId) {
    buttons.get(sectionId)?.focus();
  },
} satisfies SectionedLayoutHandle);
</script>

<template>
  <section class="settings-view">
    <slot name="header" />
    <div class="settings-body">
      <nav class="settings-nav" :aria-label="render(navLabel)">
        <button
          v-for="section in sections"
          :key="section.id"
          :ref="(element) => keepButton(section, element)"
          :class="['settings-nav-item', { 'is-selected': section.id === current?.id }]"
          type="button"
          :aria-current="section.id === current?.id ? 'page' : 'false'"
          @click="select(section)"
        >
          <AppText :text="section.label" />
        </button>
      </nav>
      <div
        ref="content"
        class="settings-content"
        :tabindex="isContentFocusable ? 0 : undefined"
        :role="isContentFocusable ? 'region' : undefined"
        :aria-label="isContentFocusable && current ? render(current.label) : undefined"
      >
        <template v-for="section in sections" :key="section.id">
          <div v-if="opened.has(section.id)" :hidden="section.id !== current?.id"><slot :name="section.id" /></div>
        </template>
      </div>
    </div>
  </section>
</template>
