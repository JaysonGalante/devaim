<script setup lang="ts">
import { computed, nextTick, shallowRef, useTemplateRef } from 'vue';
import type { ProjectFolder } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { useCollapsedFolders } from '../../application/collapsed-folders.ts';
import type { FolderNaming } from '../../application/use-folder-dialogs.ts';
import { useProjectTree } from '../../application/use-project-tree.ts';
import { useTreeChanges } from '../../application/use-tree-changes.ts';
import type { DeletionProblem } from '../../domain/folder-deletion.ts';
import {
  type TreeItem,
  chooseItemAfterRemoval,
  listBusyFolderIds,
  listDestinationIds,
  listVisibleItems,
} from '../../domain/project-tree.ts';
import DeletionProblemDialog from './DeletionProblemDialog.vue';
import FolderChoiceView from './FolderChoiceView.vue';
import FolderNameView from './FolderNameView.vue';
import ProjectSidebar from './ProjectSidebar.vue';
import type { ProjectSidebarHandle } from './handles.ts';
import type { TreeAction, TreeState } from './tree-actions.ts';

// The sidebar, with the dialogs of its folders. It asks the shell to open a project, to create one in a folder, null being
// outside every folder, and to close those that a deleted folder took with it. The headerActions slot goes before its
// buttons, and the footer slot under its list.
const { selectedProjectId } = defineProps<{ selectedProjectId: string | null }>();
const emit = defineEmits<{
  openProject: [projectId: string];
  createProject: [folderId: string | null];
  projectsDeleted: [projectIds: readonly string[]];
}>();
defineSlots<{ headerActions?(): unknown; footer?(): unknown }>();

type OpenDialog = { readonly kind: 'name'; readonly naming: FolderNaming } | { readonly kind: 'destination'; readonly item: TreeItem };

const { items, tree, projectTypes } = useProjectTree();
const collapsedFolders = useCollapsedFolders();
const { deletingFolderIds, deleteFolder, dropItem, dropError, dropFailures } = useTreeChanges();
const sidebar = useTemplateRef<ProjectSidebarHandle>('sidebar');
const dialog = shallowRef<OpenDialog | null>(null);
// Why folders are still there after their deletion. A deletion can end while the user names a folder, or reads why another
// one is still there: its dialog opens over the others, which keep what they hold, and the user closes the last one first.
// focused is what had the focus once the deletion ended.
const problems = shallowRef<ReadonlyArray<{ readonly id: number; readonly problem: DeletionProblem; readonly focused: Element | null }>>(
  [],
);
let lastProblemId = 0;

const folderIds = computed(() => items.value.folders.map(({ id }) => id));
const areAllCollapsed = computed(() => folderIds.value.every((id) => collapsedFolders.ids.has(id)));
const state = computed(
  (): TreeState => ({
    collapsedIds: collapsedFolders.ids,
    deletingIds: deletingFolderIds.value,
    busyIds: listBusyFolderIds(items.value.folders, deletingFolderIds.value),
    selectedProjectId,
  }),
);

function toggleAll(): void {
  if (areAllCollapsed.value) collapsedFolders.expandAll();
  else collapsedFolders.collapse(folderIds.value);
}

function act(action: TreeAction): void {
  switch (action.kind) {
    case 'open-project':
      emit('openProject', action.projectId);
      break;
    case 'toggle-folder':
      collapsedFolders.toggle(action.folderId);
      break;
    case 'create-project':
      emit('createProject', action.folderId);
      break;
    case 'create-folder':
      dialog.value = { kind: 'name', naming: { kind: 'create', parentId: action.parentId } };
      break;
    case 'rename-folder':
      dialog.value = { kind: 'name', naming: { kind: 'rename', folder: action.folder } };
      break;
    case 'choose-destination':
      dialog.value = { kind: 'destination', item: action.item };
      break;
    case 'delete-folder':
      void removeFolder(action.folder);
      break;
    default:
      throw new UnreachableCaseError(action);
  }
}

// The row leaves its place and is drawn again in its new folder. It takes the focus when nothing has it any more, as when
// it had it itself.
async function moveDroppedItem(item: TreeItem, folderId: string | null): Promise<void> {
  await dropItem(item, folderId);
  await focusIfLost(item);
}

// The menu of the folder is unavailable while devaim deletes it, so the focus goes to the name of the folder. It then goes
// to the row that takes its place.
async function removeFolder({ id }: ProjectFolder): Promise<void> {
  const item: TreeItem = { kind: 'folder', id };
  const before = listVisibleItems(tree.value, collapsedFolders.ids);
  sidebar.value?.focusItem(item);
  const { removedProjectIds, problem } = await deleteFolder(id);
  const focused = document.activeElement;
  if (removedProjectIds.length > 0) emit('projectsDeleted', removedProjectIds);
  await focusIfLost(chooseItemAfterRemoval(item, { before, after: listVisibleItems(tree.value, collapsedFolders.ids) }));
  if (problem) problems.value = [...problems.value, { id: ++lastProblemId, problem, focused }];
}

// When the open project went with the folder, the next one took the focus before the dialog did. So the dialog cannot tell
// where the user was.
function giveFocusBack(focused: Element | null): void {
  if (focused instanceof HTMLElement && focused !== document.body) focused.focus();
}

async function focusIfLost(item: TreeItem | null): Promise<void> {
  await nextTick();
  if (document.activeElement === document.body) sidebar.value?.focusItem(item);
}
</script>

<template>
  <ProjectSidebar
    v-if="projectTypes"
    ref="sidebar"
    :tree="tree"
    :project-types="projectTypes"
    :state="state"
    :are-all-collapsed="areAllCollapsed"
    :error="dropError"
    :failures="dropFailures"
    :list-destination-ids="(item) => listDestinationIds(item, items, state.busyIds)"
    @create-project="emit('createProject', null)"
    @create-folder="dialog = { kind: 'name', naming: { kind: 'create', parentId: null } }"
    @toggle-all="toggleAll"
    @action="act"
    @drop="moveDroppedItem"
  >
    <template #headerActions><slot name="headerActions" /></template>
    <template #footer><slot name="footer" /></template>
  </ProjectSidebar>
  <FolderNameView v-if="dialog?.kind === 'name'" :naming="dialog.naming" @close="dialog = null" />
  <FolderChoiceView v-else-if="dialog?.kind === 'destination'" :item="dialog.item" @close="dialog = null" />
  <DeletionProblemDialog
    v-for="{ id, problem, focused } in problems"
    :key="id"
    :problem="problem"
    @close="problems = problems.filter((other) => other.id !== id)"
    @closed="giveFocusBack(focused)"
  />
</template>
