<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseCard, BaseErrorMessage, BaseStatusMessage, type TitleHandle } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { InvestigationFix, InvestigationStatus } from '../domain/investigation-status.ts';
import ConfidenceCard from './ConfidenceCard.vue';
import FixCard from './FixCard.vue';
import type { InvestigationDashboardHandle } from './handles.ts';

// The dashboard of a bug investigation: the confidence of the agent, the root cause, the fixes that it proposes, and the
// connectors of the slot. The last status stays while the agent writes a new one, or when it cannot be read. The reason
// shows above it.
const { status, isBeingWritten, error, failures, chosenFixId, isSending, sendingFailure } = defineProps<{
  // Null when the agent said nothing yet, undefined until its status was read once.
  status: InvestigationStatus | null | undefined;
  isBeingWritten: boolean;
  error: unknown;
  failures: number;
  chosenFixId: string | null;
  isSending: boolean;
  // Why a fix was not sent, which shows on that fix.
  sendingFailure: { readonly fixKey: string; readonly error: Error } | null;
}>();
const emit = defineEmits<{ openDetails: [fix: InvestigationFix]; implement: [fix: InvestigationFix] }>();
defineSlots<{ connectors(): unknown }>();

const fixesCard = useTemplateRef<TitleHandle>('fixesCard');
const fixes = computed(() => status?.fixes ?? []);

function focusFixes(): void {
  fixesCard.value?.focusTitle();
}

defineExpose({ focusFixes } satisfies InvestigationDashboardHandle);
</script>

<template>
  <div class="dashboard panel-scroll">
    <BaseErrorMessage :key="failures" :error="error" />
    <BaseStatusMessage
      class="dashboard-note"
      :message="isBeingWritten ? text('bug.dashboard.statusBeingWritten') : null"
      :is-visually-hidden="!isBeingWritten"
    />
    <template v-if="status !== undefined">
      <div class="dashboard-row">
        <ConfidenceCard :status="status" />
        <BaseCard :title="text('bug.dashboard.rootCause')" :title-level="2">
          <p v-if="status?.rootCause">{{ status.rootCause }}</p>
          <p v-else class="muted"><AppText :text="text('bug.dashboard.noHypothesisYet')" /></p>
        </BaseCard>
      </div>
      <div>
        <BaseCard
          ref="fixesCard"
          :title="text('bug.dashboard.possibleFixes')"
          :title-level="2"
          is-title-focusable
          :count="fixes.length || undefined"
        >
          <p v-if="fixes.length === 0" class="muted"><AppText :text="text('bug.dashboard.noFixYet')" /></p>
          <div v-else class="fix-list">
            <FixCard
              v-for="fix in fixes"
              :key="fix.key"
              :fix="fix"
              :is-chosen="fix.id === chosenFixId"
              :is-sending="isSending"
              :error="sendingFailure?.fixKey === fix.key ? sendingFailure.error : null"
              @open-details="emit('openDetails', fix)"
              @implement="emit('implement', fix)"
              @lose-focus="focusFixes"
            />
          </div>
        </BaseCard>
      </div>
    </template>
    <div><slot name="connectors" /></div>
  </div>
</template>
