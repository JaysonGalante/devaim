<script setup lang="ts">
import { text } from '#shared/i18n/text.ts';
import { type FolderNaming, useFolderNaming } from '../../application/use-folder-dialogs.ts';
import FolderNameDialog from './FolderNameDialog.vue';

// The dialog that creates or renames a folder, while the sidebar draws it. close reports that it ended, saved or not.
const { naming } = defineProps<{ naming: FolderNaming }>();
const emit = defineEmits<{ close: [] }>();

const { isSaving, error, failures, save } = useFolderNaming(naming, {
  onSaved: () => {
    emit('close');
  },
});
const isRename = naming.kind === 'rename';
const title = isRename
  ? text('projects.folders.renameFolder')
  : text(naming.parentId === null ? 'projects.folders.newFolder' : 'projects.folders.newSubfolder');
</script>

<template>
  <FolderNameDialog
    :title="title"
    :confirm-label="text(isRename ? 'projects.folders.rename' : 'projects.folders.createFolder')"
    :initial-name="naming.kind === 'rename' ? naming.folder.name : ''"
    :error="error"
    :failures="failures"
    :is-saving="isSaving"
    @save="save"
    @close="emit('close')"
  />
</template>
