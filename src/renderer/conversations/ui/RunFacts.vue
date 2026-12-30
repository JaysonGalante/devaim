<script setup lang="ts">
import { computed } from 'vue';
import { AppText, formatCost, formatShare, formatTokenCount, useLanguage, useText } from '#renderer/shared/i18n/index.ts';
import { BaseLinkButton } from '#renderer/shared/ui/index.ts';
import type { ConversationUsage } from '#shared/contract';
import { type Text, rawText, text } from '#shared/i18n/text.ts';
import { findContextShare, isNearlyFull } from '../domain/run.ts';

// What the work of the agent changes and uses: the files of the branch, the context of the model, and the cost. What nothing tells
// does not show. Short, it leaves out the words, and the lineCounts slot, which tells how many lines change.
const { fileCount, usage, isShort } = defineProps<{ fileCount: number; usage: ConversationUsage; isShort: boolean }>();
const emit = defineEmits<{ openChanges: [] }>();
defineSlots<{ lineCounts(): unknown }>();

const render = useText();
const language = useLanguage();

const files = computed(() => {
  if (fileCount === 0) return null;
  if (fileCount === 1) return { label: text('conversations.run.file'), name: text('conversations.run.fileLabel') };
  return { label: text('conversations.run.files', { count: fileCount }), name: text('conversations.run.filesLabel', { count: fileCount }) };
});
const context = computed((): { share: number | null; label: Text; hint: Text } | null => {
  const { contextTokens, contextLimit } = usage;
  if (contextTokens === null) return null;
  const used = formatTokenCount(contextTokens, language);
  const share = findContextShare(usage);
  if (share === null || contextLimit === null) {
    const label = text('conversations.run.contextTokens', { used });
    return { share: null, label, hint: label };
  }
  const percent = formatShare(share, language);
  return {
    share,
    label: isShort ? rawText(percent) : text('conversations.run.context', { percent }),
    hint: text('conversations.run.contextHint', { used, limit: formatTokenCount(contextLimit, language) }),
  };
});
const cost = computed(() => (usage.cost > 0 ? formatCost(usage.cost, language) : null));
</script>

<template>
  <div class="run-facts" :class="{ 'is-short': isShort }">
    <span v-if="files" class="run-files">
      <BaseLinkButton :label="files.label" :aria-label="files.name" @click="emit('openChanges')" />
      <slot v-if="!isShort" name="lineCounts" />
    </span>
    <span v-if="context" class="run-context" :title="render(context.hint)">
      <span
        v-if="context.share !== null"
        :class="[isShort ? 'context-ring' : 'context-bar', { 'is-nearly-full': isNearlyFull(context.share) }]"
        :style="{ '--share': context.share }"
        aria-hidden="true"
      />
      <AppText :text="context.label" />
      <span v-if="isShort && context.share !== null" class="visually-hidden">{{ render(text('conversations.run.contextShort')) }}</span>
    </span>
    <span v-if="cost" class="run-cost" :title="render(text('conversations.run.costHint'))">
      <span class="visually-hidden">{{ render(text('conversations.run.cost')) }}</span>
      <AppText :text="cost" />
    </span>
  </div>
</template>

<style scoped lang="scss">
.run-facts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-4);
  align-items: center;
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
}

.run-facts.is-short {
  gap: var(--space-1) var(--space-3);
}

.run-files,
.run-context {
  display: inline-flex;
  gap: var(--space-2);
  align-items: center;
}

.context-bar,
.context-ring {
  --used: var(--text-muted);

  flex: none;
}

.context-bar.is-nearly-full,
.context-ring.is-nearly-full {
  --used: var(--warning);
}

.context-bar {
  width: 64px;
  height: 4px;
  border-radius: var(--radius-full);
  background: linear-gradient(to right, var(--used) calc(var(--share) * 100%), var(--border-strong) 0);
}

.context-ring {
  width: 14px;
  height: 14px;
  border-radius: var(--radius-full);
  background: conic-gradient(var(--used) calc(var(--share) * 1turn), var(--border-strong) 0);
  mask: radial-gradient(closest-side, transparent 60%, black 62%);
}

// In a narrow panel, the header keeps the files and the context on its line.
@container (max-width: 360px) {
  .is-short > .run-cost {
    display: none;
  }
}
</style>
