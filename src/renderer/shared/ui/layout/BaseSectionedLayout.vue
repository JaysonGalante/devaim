<script setup lang="ts" generic="Id extends string">
import { computed, shallowReactive, useId, useTemplateRef, watch } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import BaseIcon from './BaseIcon.vue';
import type { SectionPart, SectionedLayoutHandle } from './layouts.ts';

// A view split into sections, such as Settings: the header slot, a navigation on the left, and the content of the
// section that v-model holds, from the slot of its id; an unknown id selects the first section, and no section is
// named header. A section can carry an icon, a short description (linked by aria-describedby so its accessible name
// stays the title), and isPinnedBottom to sit in a footer separated at the bottom of the navigation. A section is
// created the first time it is chosen, and kept while hidden, so it keeps its state. The content scrolls back to the
// top on a new section. A focusable content is a region named after its section, which the keyboard can scroll, as in
// Help.
// show reports each time a section shows: on mount, when the user picks a section, the selected one included, and
// when the screen changes the model. focusSection() gives the focus to the name of a section in the navigation.
const { sections, navLabel, isContentFocusable } = defineProps<{
  sections: readonly SectionPart<Id>[];
  navLabel: Text | string;
  isContentFocusable?: boolean;
}>();
const emit = defineEmits<{ show: [sectionId: Id] }>();
defineSlots<{ header?(): unknown } & { [SectionId in Id]?: () => unknown }>();
const selected = defineModel<Id>({ required: true });

const id = useId();
const render = useText();
const content = useTemplateRef<HTMLDivElement>('content');
const opened = shallowReactive(new Set<Id>());
const buttons = new Map<string, HTMLButtonElement>();
const navGroups = computed(() => {
  const main = sections.filter((section) => !section.isPinnedBottom);
  const footer = sections.filter((section) => section.isPinnedBottom);
  return [
    { key: 'main', className: 'settings-nav-list', items: main },
    ...(footer.length > 0 ? [{ key: 'footer', className: 'settings-nav-footer', items: footer }] : []),
  ];
});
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
    scrollContentToTop();
  },
  { flush: 'post' },
);

function buildDescriptionId(sectionId: Id): string {
  return `${id}-desc-${sectionId}`;
}

function keepButton(section: SectionPart<Id>, element: unknown): void {
  if (element instanceof HTMLButtonElement) buttons.set(section.id, element);
  else buttons.delete(section.id);
}

function select(section: SectionPart<Id>): void {
  if (section.id === current.value?.id) emit('show', section.id);
  else selected.value = section.id;
}

function scrollContentToTop(): void {
  if (!content.value) return;
  content.value.scrollTop = 0;
  for (const panel of content.value.querySelectorAll<HTMLElement>('.tab-panel')) panel.scrollTop = 0;
}

defineExpose({
  focusSection(sectionId) {
    buttons.get(sectionId)?.focus();
  },
  scrollContentToTop,
} satisfies SectionedLayoutHandle);
</script>

<template>
  <section class="settings-view">
    <slot name="header" />
    <div class="settings-body">
      <nav class="settings-nav" :aria-label="render(navLabel)">
        <div v-for="group in navGroups" :key="group.key" :class="group.className">
          <button
            v-for="section in group.items"
            :key="section.id"
            :ref="(element) => keepButton(section, element)"
            :class="[
              'settings-nav-item',
              { 'is-selected': section.id === current?.id, 'has-description': section.description !== undefined },
            ]"
            type="button"
            :aria-label="section.description !== undefined ? render(section.label) : undefined"
            :aria-describedby="section.description !== undefined ? buildDescriptionId(section.id) : undefined"
            :aria-current="section.id === current?.id ? 'page' : 'false'"
            @click="select(section)"
          >
            <BaseIcon v-if="section.icon" :name="section.icon" class="settings-nav-icon" />
            <span v-if="section.description !== undefined" class="settings-nav-copy">
              <span class="settings-nav-title"><AppText :text="section.label" /></span>
              <span :id="buildDescriptionId(section.id)" class="settings-nav-description"><AppText :text="section.description" /></span>
            </span>
            <span v-else class="settings-nav-title"><AppText :text="section.label" /></span>
          </button>
        </div>
      </nav>
      <div
        ref="content"
        class="settings-content"
        :tabindex="isContentFocusable ? 0 : undefined"
        :role="isContentFocusable ? 'region' : undefined"
        :aria-label="isContentFocusable && current ? render(current.label) : undefined"
      >
        <template v-for="section in sections" :key="section.id">
          <div v-if="opened.has(section.id)" class="settings-section-slot" :hidden="section.id !== current?.id">
            <slot :name="section.id" />
          </div>
        </template>
      </div>
    </div>
  </section>
</template>
