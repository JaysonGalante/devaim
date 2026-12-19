<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseStatusMessage, BaseSwitch } from '#renderer/shared/ui/index.ts';
import { NOTIFICATION_KINDS, NOTIFICATION_LIMIT, type NotificationKind } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { type MessageKey, text } from '#shared/i18n/text.ts';

// Settings → Notifications: a switch for each kind of notification, on unless the user mutes the kind, and why the last
// change was not saved.
const { mutedKinds, error } = defineProps<{ mutedKinds: readonly NotificationKind[]; error: Error | null }>();
const emit = defineEmits<{ setMuted: [kind: NotificationKind, isMuted: boolean] }>();

const KIND_TEXTS: Record<NotificationKind, { label: MessageKey; hint: MessageKey }> = {
  'scheduled-task': { label: 'settings.notifications.scheduledTasks', hint: 'settings.notifications.scheduledTasksHint' },
  'investigation-done': { label: 'settings.notifications.investigationDone', hint: 'settings.notifications.investigationDoneHint' },
  'agent-done': { label: 'settings.notifications.agentDone', hint: 'settings.notifications.agentDoneHint' },
  error: { label: 'settings.notifications.errors', hint: 'settings.notifications.errorsHint' },
  'update-available': { label: 'settings.notifications.updateAvailable', hint: 'settings.notifications.updateAvailableHint' },
};
</script>

<template>
  <div class="settings-section">
    <h2 class="settings-section-title"><AppText :text="text('common.notifications')" /></h2>
    <p class="muted"><AppText :text="text('settings.notifications.description', { count: NOTIFICATION_LIMIT })" /></p>
    <div class="settings-cards">
      <BaseSwitch
        v-for="kind in NOTIFICATION_KINDS"
        :key="kind"
        :model-value="!mutedKinds.includes(kind)"
        :label="text(KIND_TEXTS[kind].label)"
        :hint="text(KIND_TEXTS[kind].hint)"
        @update:model-value="(isOn: boolean) => emit('setMuted', kind, !isOn)"
      />
    </div>
    <BaseStatusMessage :message="error === null ? null : describeError(error)" is-small />
  </div>
</template>
