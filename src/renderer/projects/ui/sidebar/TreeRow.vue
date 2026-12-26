<script setup lang="ts">
import { computed } from 'vue';
import type { TreeItem } from '../../domain/project-tree.ts';
import { buildRowFocusKey } from './tree-actions.ts';
import { useTreeDrag } from './tree-drag.ts';

// A row of the sidebar, which the user drags to another folder unless devaim is deleting it. A drop on it goes to
// dropFolderId: the folder of the row, or the folder that holds its project.
const { item, dropFolderId, depth, isBusy, isSelected, holdsSelection } = defineProps<{
  item: TreeItem;
  dropFolderId: string | null;
  depth: number;
  isBusy: boolean;
  isSelected?: boolean;
  // Whether the open project is in the folder of the row, out of sight.
  holdsSelection?: boolean;
}>();
defineSlots<{ default(): unknown }>();

const drag = useTreeDrag();
const place = computed(() => ({ key: buildRowFocusKey(item), folderId: dropFolderId }));
</script>

<template>
  <div
    :class="[
      'tree-row',
      `${item.kind}-row`,
      { 'is-selected': isSelected, 'contains-selection': holdsSelection, 'is-drop-target': drag.target.value === place.key },
    ]"
    :style="{ '--depth': String(depth) }"
    :draggable="!isBusy"
    @dragstart="drag.start($event, item)"
    @dragend="drag.end()"
    @dragover="drag.over($event, place)"
    @dragleave="drag.leave($event, place)"
    @drop="drag.drop($event, place)"
  >
    <slot />
  </div>
</template>
