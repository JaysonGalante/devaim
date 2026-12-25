<script setup lang="ts">
import { ConfluencePagesView } from '#renderer/confluence/index.ts';
import DriStatusView from './DriStatusView.vue';

// The Dashboard tab of a DRI project: what the agent says of the feature, over the Confluence pages of the project. The
// workspace mounts it the first time the tab shows, and keeps it until it closes.
const { projectId, isShown } = defineProps<{ projectId: string; isShown: boolean }>();
</script>

<template>
  <div class="dashboard panel-scroll">
    <DriStatusView :project-id="projectId" :is-shown="isShown" />
    <div><ConfluencePagesView :project-id="projectId" :is-shown="isShown" /></div>
  </div>
</template>
