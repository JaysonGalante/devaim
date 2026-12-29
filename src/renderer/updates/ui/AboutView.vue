<script setup lang="ts">
import { useSetting } from '#renderer/settings/index.ts';
import { useUpdates } from '../application/use-updates.ts';
import AboutSection from './AboutSection.vue';

// Settings → About, on the state of the updates, which the settings view reads again each time it shows the section,
// and on the switch of the automatic check, which the settings hold. The settings are seeded when the window starts.
const {
  state,
  readError,
  readAt,
  isChecking,
  checkError,
  download,
  licensesError,
  checkNow,
  downloadInstaller,
  openRelease,
  openLicenses,
  openLink,
} = useUpdates();
const {
  value: isUpdateCheckAutomatic,
  error: automaticCheckError,
  change: changeUpdateCheckAutomatic,
} = useSetting('isUpdateCheckAutomatic');
</script>

<template>
  <AboutSection
    v-if="isUpdateCheckAutomatic !== undefined"
    :state="state"
    :read-error="readError"
    :read-at="readAt"
    :is-checking="isChecking"
    :check-error="checkError"
    :download="download"
    :licenses-error="licensesError"
    :is-update-check-automatic="isUpdateCheckAutomatic"
    :automatic-check-error="automaticCheckError"
    @update:is-update-check-automatic="changeUpdateCheckAutomatic"
    @check-now="checkNow"
    @download="downloadInstaller"
    @open-release="openRelease"
    @open-licenses="openLicenses"
    @open-link="openLink"
  />
</template>
