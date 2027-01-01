<script setup lang="ts">
import { computed, shallowRef, useId, useTemplateRef, watch } from 'vue';
import { AppText, formatRelativeTime, useClock, useLanguage } from '#renderer/shared/i18n/index.ts';
import {
  BaseButton,
  BaseErrorMessage,
  BaseIcon,
  BaseIconButton,
  BaseLinkButton,
  BasePill,
  type ButtonHandle,
} from '#renderer/shared/ui/index.ts';
import { rawText, text } from '#shared/i18n/text.ts';
import { usePromptDrafts } from '../application/prompt-drafts.ts';
import { useQuickPrompts } from '../application/use-quick-prompts.ts';
import { promptContextLabel, promptTitle } from '../domain/prompt-labels.ts';

const { selectedId } = defineProps<{ selectedId: string | null }>();
const emit = defineEmits<{ create: []; open: [id: string]; history: [] }>();
const { prompts, error } = useQuickPrompts();
const drafts = usePromptDrafts();
const isOpen = shallowRef(false);
const { now: clock, tick } = useClock();
watch(prompts, tick);
const language = useLanguage();
const listId = useId();
const createButton = useTemplateRef<ButtonHandle>('create');
const shortcuts = computed(() => [
  ...drafts.entries.map(({ id, preview }) => ({ id, title: text('quickPrompts.draft', { preview }), saved: null })),
  ...prompts.value.slice(0, 5).map((prompt) => ({ id: prompt.id, title: promptTitle(prompt), saved: prompt })),
]);

watch(
  () => selectedId,
  (_, previous) => {
    if (previous && drafts.ids.includes(previous)) isOpen.value = true;
  },
);

defineExpose({ focusCreate: () => createButton.value?.focus() });
</script>

<template>
  <section class="quick-prompt-sidebar" :aria-labelledby="`${listId}-title`">
    <div class="quick-prompt-heading">
      <BaseButton
        :id="`${listId}-title`"
        :label="text('quickPrompts.section')"
        :aria-label="text('quickPrompts.sectionCount', { count: prompts.length })"
        variant="quiet"
        :aria-expanded="isOpen"
        :aria-controls="listId"
        @click="isOpen = !isOpen"
      >
        <template #before><BaseIcon :name="isOpen ? 'chevron-down' : 'chevron'" /></template>
        <template #after><BasePill :label="rawText(String(prompts.length))" /></template>
      </BaseButton>
      <BaseIconButton
        ref="create"
        icon="plus"
        :label="text('quickPrompts.new')"
        aria-keyshortcuts="Control+Shift+K"
        @click="emit('create')"
      />
    </div>
    <p class="quick-prompt-hint muted">
      <AppText :text="text('quickPrompts.hint')" /> · <kbd><AppText :text="rawText('Ctrl+Shift+K')" /></kbd>
    </p>
    <div v-show="isOpen" :id="listId">
      <BaseErrorMessage :error="error" />
      <ul class="recent-prompts">
        <li v-for="{ id, title, saved } in shortcuts" :key="id">
          <button
            type="button"
            class="project-item prompt-item"
            :aria-current="id === selectedId ? 'page' : undefined"
            @click="emit('open', id)"
          >
            <BaseIcon name="new-conversation" />
            <span class="project-item-text">
              <span class="project-item-title"><AppText :text="title" /></span>
              <span v-if="saved" class="project-item-meta">
                <AppText :text="promptContextLabel(saved)" /> · <AppText :text="formatRelativeTime(saved.updatedAt, language, clock)" />
              </span>
            </span>
          </button>
        </li>
      </ul>
      <BaseLinkButton class="history-link" :label="text('quickPrompts.history')" @click="emit('history')" />
    </div>
  </section>
</template>

<style scoped lang="scss">
.quick-prompt-sidebar {
  max-height: 48%;
  overflow-y: auto;
  padding: var(--space-2);
  border-top: 1px solid var(--border);
}
.quick-prompt-heading {
  display: flex;
  justify-content: space-between;
  gap: var(--space-1);
}
.quick-prompt-hint {
  margin: var(--space-1) var(--space-2);
  font-size: var(--font-size-xs);
}
.recent-prompts {
  padding: 0;
  margin: var(--space-1) 0;
  list-style: none;
}
.prompt-item:hover {
  background: var(--bg-hover);
}
.prompt-item[aria-current='page'] {
  background: var(--accent-soft);
}
.history-link {
  margin: var(--space-1) var(--space-2);
}
</style>
