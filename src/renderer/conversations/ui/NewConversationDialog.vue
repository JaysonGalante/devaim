<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseDialog } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';

// Asks the user before devaim stops an agent that works, to start a new conversation.
const emit = defineEmits<{ confirm: []; close: [] }>();
</script>

<template>
  <BaseDialog :open="true" :title="text('conversations.newDialog.title')" size="narrow" @update:open="emit('close')">
    <p><AppText :text="text('conversations.newDialog.stops')" /></p>
    <p class="muted"><AppText :text="text('conversations.newDialog.history')" /></p>
    <template #footer>
      <BaseButton :label="text('common.cancel')" variant="quiet" size="regular" @click="emit('close')" />
      <BaseButton :label="text('conversations.tab.new')" variant="primary" size="regular" @click="emit('confirm')" />
    </template>
  </BaseDialog>
</template>
