<script setup lang="ts">
import { useTemplateRef } from 'vue';
import type { NotificationTarget } from '#shared/contract';
import { useNotificationCenter } from '../application/use-notification-center.ts';
import NotificationCenter from './NotificationCenter.vue';
import type { NotificationCenterHandle } from './handles.ts';

// The bell of the sidebar and its notifications. It asks the shell to open what a notification is about, whether the
// user clicks it in the list or in the notifications of the system.
const emit = defineEmits<{ open: [target: NotificationTarget] }>();

const center = useTemplateRef<NotificationCenterHandle>('center');
const { notifications, projects, error, lastAdded, addedCount, isClearing, clear, markRead } = useNotificationCenter({
  onOpened: ({ target }) => {
    emit('open', target);
  },
});

// Unless the user closed the list meanwhile, closing it gives the focus back to the bell.
async function clearAndClose(): Promise<void> {
  if (await clear()) center.value?.close();
}
</script>

<template>
  <NotificationCenter
    ref="center"
    :notifications="notifications"
    :projects="projects"
    :error="error"
    :last-added="lastAdded"
    :added-count="addedCount"
    :is-clearing="isClearing"
    @open="({ target }) => emit('open', target)"
    @clear="clearAndClose"
    @closed="markRead"
  />
</template>
