<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseDialog, BaseErrorMessage } from '#renderer/shared/ui/index.ts';
import { MarkdownView } from '#renderer/shared/widgets/index.ts';
import { text } from '#shared/i18n/text.ts';
import { describeFixTitle } from '../domain/investigation-labels.ts';
import type { InvestigationFix } from '../domain/investigation-status.ts';
import FixPills from './FixPills.vue';
import ImplementButton from './ImplementButton.vue';

// The details of a fix, as the agent writes them now, so that the user implements the fix that shows. Once the agent
// removed the fix, its last version stays to read, and nothing can be sent.
const { fix, isChosen, isRemoved, isSending } = defineProps<{
  fix: InvestigationFix;
  isChosen: boolean;
  isRemoved: boolean;
  // Whether a fix is being sent, this one or another.
  isSending: boolean;
}>();
const emit = defineEmits<{ implement: []; close: []; closed: []; openLink: [url: string] }>();
</script>

<template>
  <BaseDialog :open="true" :title="describeFixTitle(fix)" @update:open="emit('close')" @closed="emit('closed')">
    <div v-if="fix.effort || fix.risk" class="fix-header"><FixPills :fix="fix" /></div>
    <MarkdownView
      v-if="fix.details.trim()"
      class="fix-details"
      :markdown="fix.details"
      :heading-offset="1"
      are-images-links
      @open-link="emit('openLink', $event)"
    />
    <template v-else>
      <p v-if="fix.summary">{{ fix.summary }}</p>
      <p class="muted"><AppText :text="text('bug.fixDetails.noDetails')" /></p>
    </template>
    <template #footer>
      <BaseErrorMessage :error="isRemoved ? text('bug.dashboard.fixRemoved') : null" />
      <BaseButton :label="text('common.close')" variant="quiet" size="regular" @click="emit('close')" />
      <ImplementButton :is-chosen="isChosen" :is-unavailable="isRemoved || isSending" @implement="emit('implement')" />
    </template>
  </BaseDialog>
</template>
