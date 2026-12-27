<script setup lang="ts">
import type { LiveStatuses } from '../application/use-live-statuses.ts';
import { useOverviewRows } from '../application/use-overview-rows.ts';
import type { StatusPlace } from '../domain/status-action.ts';
import OverviewScreen from './OverviewScreen.vue';

// Every project, by what the user has to do with it. It shows the live statuses that the shell follows for the whole window. It asks
// the shell to open a project, where the user acts when they click its action. The empty slot takes its place while the user has no
// project.
const { liveStatuses } = defineProps<{ liveStatuses: LiveStatuses }>();
const emit = defineEmits<{ openProject: [projectId: string, place: StatusPlace | null]; createProject: [] }>();
defineSlots<{ empty?(): unknown }>();

const rows = useOverviewRows(() => liveStatuses.statuses.value);
</script>

<template>
  <slot v-if="rows?.length === 0" name="empty" />
  <OverviewScreen
    v-else
    :rows="rows"
    :github-error="liveStatuses.github.error.value"
    :read-at="liveStatuses.github.readAt.value"
    :is-reading="liveStatuses.github.isReading.value"
    @open="(projectId, place) => emit('openProject', projectId, place)"
    @refresh="liveStatuses.readAgain()"
    @create-project="emit('createProject')"
  />
</template>
