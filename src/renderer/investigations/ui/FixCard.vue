<script setup lang="ts">
import { computed, onBeforeUnmount, useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseErrorMessage, BasePill } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import { describeFixTitle } from '../domain/investigation-labels.ts';
import type { InvestigationFix } from '../domain/investigation-status.ts';
import FixPills from './FixPills.vue';
import ImplementButton from './ImplementButton.vue';

// A fix that the agent proposes, with the buttons that show its details and have the agent implement it. Why it was not
// sent shows under them. The focus key lets the dialog find Details again when the agent removed the fix, then wrote it back.
const { fix, isChosen, isSending, error } = defineProps<{
  fix: InvestigationFix;
  isChosen: boolean;
  // Whether a fix is being sent, this one or another: the agent takes one at a time.
  isSending: boolean;
  error: Error | null;
}>();
// loseFocus tells that the fix goes with the focus.
const emit = defineEmits<{ openDetails: []; implement: []; loseFocus: [] }>();

const card = useTemplateRef<HTMLElement>('card');
const title = computed(() => describeFixTitle(fix));

onBeforeUnmount(() => {
  if (card.value?.contains(document.activeElement)) emit('loseFocus');
});
</script>

<template>
  <article ref="card" :class="['fix', { 'is-chosen': isChosen }]">
    <div class="fix-header">
      <h3 class="fix-title"><AppText :text="title" /></h3>
      <FixPills :fix="fix" />
      <BasePill v-if="isChosen" :label="text('bug.dashboard.chosen')" tone="accent" />
    </div>
    <p v-if="fix.summary">{{ fix.summary }}</p>
    <div class="fix-actions">
      <BaseButton
        :label="text('bug.dashboard.details')"
        :aria-label="text('bug.dashboard.detailsLabel', { title })"
        variant="quiet"
        size="regular"
        :data-focus-key="`${fix.key}:details`"
        @click="emit('openDetails')"
      />
      <ImplementButton :is-chosen="isChosen" :fix-title="title" :is-unavailable="isSending" @implement="emit('implement')" />
    </div>
    <BaseErrorMessage :error="error" is-scrolled-to />
  </article>
</template>
