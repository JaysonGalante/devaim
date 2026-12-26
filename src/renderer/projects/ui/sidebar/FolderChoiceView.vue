<script setup lang="ts">
import { text } from '#shared/i18n/text.ts';
import { useFolderChoice } from '../../application/use-folder-dialogs.ts';
import type { TreeItem } from '../../domain/project-tree.ts';
import FolderChoiceDialog from './FolderChoiceDialog.vue';

// The dialog that moves a row to another folder, while the sidebar draws it. close reports that it ended, moved or not.
const { item } = defineProps<{ item: TreeItem }>();
const emit = defineEmits<{ close: [] }>();

const { options, currentFolderId, isSaving, error, failures, save } = useFolderChoice(item, {
  onSaved: () => {
    emit('close');
  },
});
</script>

<template>
  <FolderChoiceDialog
    :title="text(item.kind === 'folder' ? 'projects.folders.moveFolder' : 'projects.folders.moveProject')"
    :options="options"
    :current-folder-id="currentFolderId"
    :error="error"
    :failures="failures"
    :is-saving="isSaving"
    @save="save"
    @close="emit('close')"
  />
</template>
