<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { useProject } from '#renderer/projects/index.ts';
import type { MoveProjectResult } from '#shared/contract';
import type { Text } from '#shared/i18n/text.ts';
import { describeKeptFolders } from '../../domain/move-notice.ts';
import type { ProjectShow } from '../../domain/workspace-tabs.ts';
import MoveProjectView from '../MoveProjectView.vue';
import OpenProjectView from './OpenProjectView.vue';

// The workspace of a project, from the first time it shows: it stays in the page while hidden, so its terminals go on.
// Once the project moved, it opens again at its new place, with other terminals and documents.
const { projectId, lastShow } = defineProps<{ projectId: string; isShown: boolean; lastShow: ProjectShow }>();

const project = useProject(projectId);
const isMoving = shallowRef(false);
const moves = shallowRef(0);
const notice = shallowRef<Text | null>(null);
// Where the window asked it to open was at its old place: at the new one, it opens on its first tabs.
const showBeforeMove = shallowRef<ProjectShow | null>(null);
const show = computed<ProjectShow>(() => (lastShow === showBeforeMove.value ? {} : lastShow));

function openAgain(result: MoveProjectResult): void {
  isMoving.value = false;
  moves.value += 1;
  showBeforeMove.value = lastShow;
  notice.value = describeKeptFolders(result);
}
</script>

<template>
  <template v-if="project">
    <OpenProjectView
      :key="moves"
      :project="project"
      :is-shown="isShown"
      :last-show="show"
      :is-moving="isMoving"
      :notice="notice"
      @move="isMoving = true"
      @close-notice="notice = null"
    />
    <MoveProjectView v-if="isMoving" :project="project" @moved="openAgain" @close="isMoving = false" />
  </template>
</template>
