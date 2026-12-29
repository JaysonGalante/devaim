<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { AppText, formatFileSize, formatRelativeTime, useLanguage } from '#renderer/shared/i18n/index.ts';
import {
  BaseButton,
  BaseCard,
  BaseFormActions,
  BaseHint,
  BaseLinkButton,
  BaseRefreshButton,
  BaseStatusMessage,
  BaseSwitch,
} from '#renderer/shared/ui/index.ts';
import { MarkdownView } from '#renderer/shared/widgets/index.ts';
import type { UpdateCheck, UpdateState } from '#shared/contract';
import { UnreachableCaseError, decodeErrorMessage, describeError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { InstallerDownload } from '../domain/installer-download.ts';

// Settings → About: the version of devaim, the switch of the automatic check and why its last change was not saved,
// and the Updates card: the outcome of the last check and when it ran, and, when it found a newer release, its notes,
// the download of its installer and a link to its page. Until the state is read, the card says only why the read
// failed.
const { state, readError, readAt, isChecking, checkError, download, licensesError, automaticCheckError } = defineProps<{
  state: UpdateState | undefined;
  readError: Error | null;
  readAt: number;
  isChecking: boolean;
  checkError: Error | null;
  download: InstallerDownload | null;
  licensesError: Error | null;
  automaticCheckError: Error | null;
}>();
const emit = defineEmits<{ checkNow: []; download: []; openRelease: []; openLicenses: []; openLink: [url: string] }>();
const isUpdateCheckAutomatic = defineModel<boolean>('isUpdateCheckAutomatic', { required: true });

const language = useLanguage();
// "Checked 2 hours ago" counts from when the card was last drawn: after each read, and as each check and each download
// starts and ends.
const drawnAt = ref(Date.now());
watch([() => readAt, () => isChecking, () => download], () => {
  drawnAt.value = Date.now();
});
const check = computed(() => state?.check ?? null);
const found = computed(() => (check.value?.status === 'available' ? check.value : null));
const summary = computed<Text | null>(() => {
  if (!state) return readError && describeError(readError);
  if (isChecking) return text('settings.about.checking');
  if (checkError) return describeError(checkError);
  if (readError) return describeError(readError);
  return describeCheck(check.value);
});
const isSummaryError = computed(() => state !== undefined && !isChecking && (checkError !== null || check.value?.status === 'failed'));
const checkedAt = computed(
  () => check.value && text('settings.about.checked', { time: formatRelativeTime(check.value.checkedAt, language, drawnAt.value) }),
);
const downloadStatus = computed<Text | null>(() => {
  if (!found.value) return null;
  if (!found.value.installer) return text('errors.updates.noInstaller');
  if (!download) return null;
  if (download.status === 'downloading') return text('settings.about.downloading', { size: formatFileSize(download.size, language) });
  if (download.status === 'failed') return describeError(download.error);
  return text(download.nextStep === 'replace-app-image' ? 'settings.about.appImageHint' : 'settings.about.installHint');
});

function describeCheck(lastCheck: UpdateCheck | null): Text {
  switch (lastCheck?.status) {
    case undefined:
      return text('settings.about.neverChecked');
    case 'up-to-date':
      return text('settings.about.upToDate');
    case 'available':
      return text('settings.about.updateAvailable', { version: lastCheck.release.version });
    case 'needs-github-cli':
      return text('settings.about.needsGithubCli');
    case 'no-access':
      return text('settings.about.noReadAccess', { repo: lastCheck.repo });
    case 'failed':
      return text('settings.about.checkFailed', { message: decodeErrorMessage(lastCheck.errorMessage) });
    default:
      throw new UnreachableCaseError(lastCheck);
  }
}
</script>

<template>
  <div class="settings-section">
    <h2 class="settings-section-title"><AppText :text="text('settings.about.title')" /></h2>
    <p class="muted"><AppText v-if="state" :text="text('settings.about.currentVersion', { version: state.currentVersion })" /></p>
    <BaseSwitch v-model="isUpdateCheckAutomatic" :label="text('settings.about.autoCheck')" :hint="text('settings.about.autoCheckHint')" />
    <BaseStatusMessage :message="automaticCheckError && describeError(automaticCheckError)" is-small />
    <BaseCard :title="text('settings.about.updates')">
      <template #actions>
        <BaseRefreshButton :label="text('settings.about.checkNow')" :is-reading="isChecking" @click="emit('checkNow')" />
      </template>
      <BaseStatusMessage :message="summary" is-strong :is-error="isSummaryError" />
      <BaseHint :message="checkedAt" />
      <div class="update-release" :hidden="found === null">
        <MarkdownView
          class="update-notes"
          :markdown="found?.release.notes ?? ''"
          :heading-offset="1"
          @open-link="(url: string) => emit('openLink', url)"
        />
        <BaseFormActions>
          <BaseButton
            :label="text('settings.about.downloadAndInstall')"
            variant="primary"
            size="regular"
            :is-busy="download?.status === 'downloading'"
            :hidden="found?.installer === null"
            @click="emit('download')"
          />
          <BaseLinkButton :label="text('settings.about.seeRelease')" @click="emit('openRelease')" />
          <BaseStatusMessage :message="downloadStatus" is-small :is-error="download?.status === 'failed'" />
        </BaseFormActions>
      </div>
    </BaseCard>
    <BaseCard :title="text('settings.about.licenses')">
      <BaseHint :message="text('settings.about.licensesHint')" />
      <BaseFormActions>
        <BaseButton :label="text('settings.about.openLicenses')" @click="emit('openLicenses')" />
        <BaseStatusMessage :message="licensesError && describeError(licensesError)" is-small is-error />
      </BaseFormActions>
    </BaseCard>
  </div>
</template>
