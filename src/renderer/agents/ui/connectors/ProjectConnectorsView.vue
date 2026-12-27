<script setup lang="ts">
import { useProjectConnectors } from '../../application/use-project-connectors.ts';
import ProjectConnectors from './ProjectConnectors.vue';

// The connectors of a project, on the dashboard of its investigation. isShown tells whether the user sees it.
const { projectId, isShown } = defineProps<{ projectId: string; isShown: boolean }>();

const { connectors, readError, readFailures, changeError, setEnabled } = useProjectConnectors(projectId, { isShown: () => isShown });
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
