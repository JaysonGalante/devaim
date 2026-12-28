<script setup lang="ts">
import { BaseBanner, BaseButton } from '#renderer/shared/ui/index.ts';
import { describeError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';

// What the user has to know or to do about a project, above its documents and its terminals.
defineProps<{
  isSetupFailed: boolean;
  isSkippingSetup: boolean;
  // Whether the agent has started already, before the setup ran again.
  hasAgent: boolean;
  // What became of the old folder, once the project moved.
  notice: Text | null;
  // Why the last action of the user failed. failures counts them, to say again one in the same words.
  error: unknown;
  failures: number;
}>();
const emit = defineEmits<{ retrySetup: []; skipSetup: []; closeNotice: []; dismissError: [] }>();
</script>

<template>
  <BaseBanner :message="isSetupFailed ? text('projects.workspace.setupFailed') : null" tone="danger">
    <template #actions>
      <BaseButton :label="text('projects.workspace.retrySetup')" @click="emit('retrySetup')" />
      <BaseButton
        :label="hasAgent ? text('projects.workspace.ignoreSetup') : text('projects.workspace.startAnyway')"
        variant="quiet"
        :is-busy="isSkippingSetup"
        @click="emit('skipSetup')"
      />
    </template>
  </BaseBanner>
  <BaseBanner :message="notice">
    <template #actions>
      <BaseButton :label="text('common.close')" variant="quiet" @click="emit('closeNotice')" />
    </template>
  </BaseBanner>
  <BaseBanner :key="failures" :message="error === null ? null : describeError(error)" tone="danger">
    <template #actions>
      <BaseButton :label="text('common.dismiss')" variant="quiet" @click="emit('dismissError')" />
    </template>
  </BaseBanner>
</template>
