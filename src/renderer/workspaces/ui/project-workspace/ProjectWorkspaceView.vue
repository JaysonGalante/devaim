<script setup lang="ts">
import { shallowRef } from 'vue';
import { useProject } from '#renderer/projects/index.ts';
import type { MoveProjectResult } from '#shared/contract';
import type { Text } from '#shared/i18n/text.ts';
import { describeKeptFolders } from '../../domain/move-notice.ts';
import MoveProjectView from '../MoveProjectView.vue';
import OpenProjectView from './OpenProjectView.vue';

// The workspace of a project, from the first time it shows: it stays in the page while hidden, so its terminals go on.
// Once the project moved, it opens again at its new place, with other terminals and documents.
const { projectId } = defineProps<{ projectId: string; isShown: boolean; lastShow: object }>();

const project = useProject(projectId);
const isMoving = shallowRef(false);
const moves = shallowRef(0);
const notice = shallowRef<Text | null>(null);

function openAgain(result: MoveProjectResult): void {
  isMoving.value = false;
  moves.value += 1;
  notice.value = describeKeptFolders(result);
}
</script>

<template>
  <template v-if="project">
    <OpenProjectView
      :key="moves"
      :project="project"
      :is-shown="isShown"
      :last-show="lastShow"
      :is-moving="isMoving"
      :notice="notice"
      @move="isMoving = true"
      @close-notice="notice = null"
    />
    <MoveProjectView v-if="isMoving" :project="project" @moved="openAgain" @close="isMoving = false" />
  </template>
</template>
