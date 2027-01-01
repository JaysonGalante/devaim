<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseDialog, BaseErrorMessage, BaseField, BaseSelect, type SelectOption } from '#renderer/shared/ui/index.ts';
import type { QuickPromptContextChoice } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

const { options, isBusy, isBlocked, initialSelection } = defineProps<{
  options: readonly (SelectOption<string> & { context: QuickPromptContextChoice })[];
  isBusy: boolean;
  isBlocked: boolean;
  initialSelection: string;
  error: unknown;
}>();
const emit = defineEmits<{ choose: [choice: QuickPromptContextChoice]; close: [] }>();
const open = shallowRef(true);
const selected = shallowRef(initialSelection);
const choice = computed(() => options.find(({ value }) => value === selected.value)?.context);

function choose(fetch: boolean): void {
  if (!choice.value) return;
  const selectedContext = choice.value;
  emit('choose', selectedContext.kind === 'repository' ? { ...selectedContext, fetch } : selectedContext);
}
</script>

<template>
  <BaseDialog v-model:open="open" :title="text('quickPrompts.attach')" size="narrow" :is-busy="isBusy" @closed="emit('close')">
    <div class="prompt-context-form">
      <BaseField :label="text('quickPrompts.context')" :hint="text('quickPrompts.contextHint')">
        <BaseSelect v-model="selected" :options="options" :disabled="isBusy" />
      </BaseField>
      <p v-if="choice?.kind === 'repository'" class="muted"><AppText :text="text('quickPrompts.fetchHint')" /></p>
      <BaseErrorMessage :error="error" />
    </div>
    <template #footer>
      <BaseButton :label="text('common.cancel')" variant="quiet" :disabled="isBusy" @click="open = false" />
      <BaseButton
        v-if="choice?.kind === 'repository'"
        :label="text('quickPrompts.useFetched')"
        :is-busy="isBusy"
        :disabled="isBlocked"
        @click="choose(false)"
      />
      <BaseButton
        :label="text(choice?.kind === 'repository' ? 'quickPrompts.fetch' : 'quickPrompts.useContext')"
        variant="primary"
        :is-busy="isBusy"
        :disabled="isBlocked || !choice"
        @click="choose(choice?.kind === 'repository')"
      />
    </template>
  </BaseDialog>
</template>

<style scoped lang="scss">
.prompt-context-form {
  padding-inline: var(--space-4);
}
</style>
