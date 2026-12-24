<script setup lang="ts">
import { computed } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseDialog } from '#renderer/shared/ui/index.ts';
import type { ReviewPublication } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

// Asks the user before devaim posts the report of the functional review, and says where it goes and who can read it. It
// follows the report: the agent can add a screenshot meanwhile.
const { publication } = defineProps<{ publication: ReviewPublication }>();
const emit = defineEmits<{ publish: []; close: [] }>();

const issue = computed(() => `${publication.repo}#${String(publication.issueNumber)}`);
const isUpdate = computed(() => publication.comment !== null);
</script>

<template>
  <BaseDialog
    :open="true"
    :title="text(isUpdate ? 'review.publish.updateConfirm' : 'review.publish.publishConfirm', { issue })"
    size="narrow"
    @update:open="emit('close')"
  >
    <p><AppText :text="text(isUpdate ? 'review.publish.replacesComment' : 'review.publish.postsComment', { issue })" /></p>
    <p v-if="publication.imageCount > 0">
      <AppText
        :text="
          text(publication.imageCount === 1 ? 'review.publish.screenshotUpload' : 'review.publish.screenshotsUpload', {
            count: publication.imageCount,
            branch: publication.branch,
            repo: publication.repo,
          })
        "
      />
    </p>
    <p class="muted"><AppText :text="text('review.publish.audience')" /></p>
    <p v-if="publication.imageCount > 0" class="muted"><AppText :text="text('review.publish.screenshotsStay')" /></p>
    <template #footer>
      <BaseButton :label="text('common.cancel')" variant="quiet" size="regular" @click="emit('close')" />
      <BaseButton
        :label="text(isUpdate ? 'review.publish.update' : 'review.publish.publish')"
        variant="primary"
        size="regular"
        @click="emit('publish')"
      />
    </template>
  </BaseDialog>
</template>
