<script setup lang="ts">
import { useProjectConnectors } from '../../application/use-project-connectors.ts';
import ProjectConnectors from './ProjectConnectors.vue';

// The connectors of a project, on the dashboard of its investigation. isShown tells whether the user sees it.
const { projectId, isShown } = defineProps<{ projectId: string; isShown: boolean }>();
// change tells that the user turned a connector on or off, once it is saved. The agent takes it when it restarts.
const emit = defineEmits<{ change: [] }>();

const { connectors, readError, readFailures, changeError, setEnabled } = useProjectConnectors(projectId, {
  isShown: () => isShown,
  onSaved: () => {
    emit('change');
  },
});
</script>

<template>
  <ProjectConnectors
    :connectors="connectors"
    :read-error="readError"
    :read-failures="readFailures"
    :change-error="changeError"
    @set-enabled="setEnabled"
  />
</template>
