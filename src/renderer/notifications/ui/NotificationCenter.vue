<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { AppText, formatRelativeTime, useLanguage } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseErrorMessage, BasePopover, BaseStatusMessage, type PopoverHandle } from '#renderer/shared/ui/index.ts';
import type { AppNotification, Project } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { KIND_TONES, countUnread, isOpenable } from '../domain/notification-list.ts';
import type { NotificationCenterHandle } from './handles.ts';

// The bell, which counts the unread notifications, and the list behind it, the latest first. The list gives the focus
// to the latest one as it opens, and reports closed once it closes. A notification closes the list and opens what it is
// about, unless it is about a deleted project. A screen reader says each notification as it arrives.
const { notifications, projects, error, lastAdded, addedCount, isClearing } = defineProps<{
  notifications: readonly AppNotification[] | undefined;
  projects: readonly Project[];
  error: Error | null;
  lastAdded: AppNotification | null;
  addedCount: number;
  isClearing: boolean;
}>();
const emit = defineEmits<{ open: [notification: AppNotification]; clear: []; closed: [] }>();

const language = useLanguage();
const popover = useTemplateRef<PopoverHandle>('popover');
const list = useTemplateRef<HTMLUListElement>('list');
const unreadCount = computed(() => countUnread(notifications ?? []));
const bellLabel = computed(() =>
  unreadCount.value > 0 ? text('notifications.center.unreadLabel', { count: unreadCount.value }) : text('common.notifications'),
);

function focusLatest(): void {
  list.value?.querySelector('button')?.focus();
}

function choose(notification: AppNotification): void {
  if (!isOpenable(notification, projects)) return;
  popover.value?.close();
  emit('open', notification);
}

defineExpose({
  close: () => {
    popover.value?.close();
  },
} satisfies NotificationCenterHandle);
</script>

<template>
  <BasePopover
    ref="popover"
    icon="bell"
    :label="bellLabel"
    :title="text('common.notifications')"
    :count="unreadCount"
    @opened="focusLatest"
    @closed="emit('closed')"
  >
    <template #actions>
      <BaseButton
        v-if="notifications?.length"
        :label="text('notifications.center.clear')"
        variant="quiet"
        :is-busy="isClearing"
        @click="emit('clear')"
      />
    </template>
    <BaseErrorMessage class="notification-error" :error="error" />
    <ul v-if="notifications" ref="list" class="notification-list">
      <li v-if="notifications.length === 0">
        <p class="muted"><AppText :text="text('notifications.center.empty')" /></p>
      </li>
      <li v-for="notification in notifications" :key="notification.id">
        <button
          :class="['notification-item', { 'is-unread': !notification.isRead }]"
          type="button"
          :aria-disabled="isOpenable(notification, projects) ? undefined : 'true'"
          @click="choose(notification)"
        >
          <span :class="['notification-marker', `tone-${KIND_TONES[notification.kind]}`]" aria-hidden="true" />
          <span class="notification-text">
            <span class="notification-title">
              <span v-if="!notification.isRead" class="visually-hidden"><AppText :text="text('notifications.center.unread')" />: </span>
              <AppText :text="notification.title" />
            </span>
            <span class="notification-body"><AppText :text="notification.body" /></span>
            <span v-if="!isOpenable(notification, projects)" class="notification-time">
              <AppText :text="text('notifications.center.projectDeleted')" />
            </span>
            <span class="notification-time"><AppText :text="formatRelativeTime(notification.createdAt, language)" /></span>
          </span>
        </button>
      </li>
    </ul>
  </BasePopover>
  <BaseStatusMessage :message="lastAdded?.title ?? null" :announcement="addedCount" is-visually-hidden />
</template>
