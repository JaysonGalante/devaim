<script setup lang="ts">
import { useMutedNotifications } from '../application/use-muted-notifications.ts';
import NotificationsSection from './NotificationsSection.vue';

// Settings → Notifications, on the kinds the settings mute. The settings are seeded when the window starts.
const { mutedKinds, error, setMuted } = useMutedNotifications();
</script>

<template>
  <NotificationsSection v-if="mutedKinds !== undefined" :muted-kinds="mutedKinds" :error="error" @set-muted="setMuted" />
</template>
