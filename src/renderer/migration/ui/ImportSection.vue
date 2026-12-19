<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import {
  BaseAsyncContent,
  BaseButton,
  BaseCard,
  BaseCheckboxList,
  BaseErrorMessage,
  BaseFormActions,
  BasePill,
  BaseSectionHeader,
  type CheckboxOption,
  type Tone,
} from '#renderer/shared/ui/index.ts';
import type { ImportItemId, ImportResult, ImportScan } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

// Settings → Import: what Claude Code holds that devaim can import, each item found checked, with its count, and the
// Import button, which stays off until an item is checked. A scan shows that it looks at the setup, or why it could
// not, in place of the items, and checks again the items found. What the last import did, or why it failed, shows
// under them.
const { scan, isScanning, scanError, scannedAt, results, importError } = defineProps<{
  scan: ImportScan | undefined;
  isScanning: boolean;
  scanError: Error | null;
  scannedAt: number;
  results: readonly ImportResult[] | null;
  importError: Error | null;
}>();
const emit = defineEmits<{ scanAgain: []; import: [itemIds: readonly ImportItemId[]] }>();

const options = computed(
  (): Array<CheckboxOption<ImportItemId>> =>
    (scan?.items ?? []).map((item) => ({
      value: item.id,
      label: text(item.label),
      hint: text(item.description),
      disabled: item.count === 0,
    })),
);
const countsById = computed(() => new Map((scan?.items ?? []).map((item): [ImportItemId, number] => [item.id, item.count])));
const checked = shallowRef<readonly ImportItemId[]>([]);
// Each scan checks again the items found, as the old section drew them afresh.
watch(
  () => scannedAt,
  () => {
    checked.value = (scan?.items ?? []).filter((item) => item.count > 0).map((item) => item.id);
  },
  { immediate: true },
);
// Each failure draws its alert afresh, so that a screen reader says it again, even in the same words.
const failures = ref(0);
watch(
  () => importError,
  (error) => {
    if (error !== null) failures.value += 1;
  },
);

function describeCount(itemId: ImportItemId): { label: Text | string; tone: Tone } {
  const count = countsById.value.get(itemId) ?? 0;
  return count === 0 ? { label: text('settings.import.nothingFound'), tone: 'neutral' } : { label: String(count), tone: 'accent' };
}
</script>

<template>
  <div class="settings-section">
    <BaseSectionHeader :title="text('settings.import.title')">
      <BaseButton :label="text('settings.import.scanAgain')" variant="quiet" @click="emit('scanAgain')" />
    </BaseSectionHeader>
    <p class="muted"><AppText :text="text('settings.import.description')" /></p>
    <BaseAsyncContent class="settings-cards" :is-loading="isScanning" :error="scanError" :loading-text="text('settings.import.loading')">
      <BaseCard v-if="scan" :title="text('settings.import.source', { source: scan.source })">
        <BaseCheckboxList v-model="checked" :options="options">
          <template #after="{ option }">
            <BasePill v-bind="describeCount(option.value)" />
          </template>
        </BaseCheckboxList>
        <BaseFormActions>
          <BaseButton
            :label="text('settings.import.importSelected')"
            variant="primary"
            size="regular"
            :disabled="checked.length === 0"
            @click="emit('import', checked)"
          />
        </BaseFormActions>
      </BaseCard>
    </BaseAsyncContent>
    <div aria-live="polite">
      <BaseErrorMessage :key="failures" :error="importError" />
      <BaseCard v-if="results" :title="text('settings.import.done')">
        <ul class="check-list">
          <li v-for="result in results" :key="result.id" class="check-item">
            <span class="check-marker tone-success" aria-hidden="true">✓</span>
            <span class="check-text">
              <span><AppText :text="text(result.label)" /></span>
              <span class="muted">
                <AppText :text="text('settings.import.result', { imported: result.importedCount, skipped: result.skippedCount })" />
              </span>
              <p v-if="result.note" class="muted"><AppText :text="result.note" /></p>
            </span>
          </li>
        </ul>
      </BaseCard>
    </div>
  </div>
</template>
