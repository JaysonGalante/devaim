<script setup lang="ts">
import { shallowRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseDialog, BaseErrorMessage } from '#renderer/shared/ui/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';

defineProps<{ title: Text; transcript: string; isForFreeProject: boolean; isBusy: boolean; error: unknown }>();
const emit = defineEmits<{ confirm: []; close: [] }>();
const open = shallowRef(true);
</script>

<template>
  <BaseDialog v-model:open="open" :title="title" size="narrow" :is-busy="isBusy" @closed="emit('close')">
    <div class="handoff">
      <p class="muted"><AppText :text="text(isForFreeProject ? 'quickPrompts.handoffFreeBody' : 'quickPrompts.handoffBody')" /></p>
      <pre class="transcript" tabindex="0">{{ transcript }}</pre>
      <BaseErrorMessage :error="error" />
    </div>
    <template #footer>
      <BaseButton :label="text('common.cancel')" variant="quiet" :disabled="isBusy" @click="open = false" />
      <BaseButton
        :label="text(isForFreeProject ? 'projects.newProject.continue' : 'quickPrompts.handoffSend')"
        variant="primary"
        :is-busy="isBusy"
        @click="emit('confirm')"
      />
    </template>
  </BaseDialog>
</template>

<style scoped lang="scss">
.handoff {
  padding-inline: var(--space-4);
}
.transcript {
  overflow: auto;
  max-height: 48vh;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--bg-elevated);
  padding: var(--space-3);
  border-radius: var(--radius-md);
}
</style>
