<script setup lang="ts">
import { onBeforeUnmount, shallowRef, useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseErrorMessage, BaseTextInput } from '#renderer/shared/ui/index.ts';
import { rawText, text } from '#shared/i18n/text.ts';

// The form to link the root page of a project, by its address.
const { isBusy, error, failures } = defineProps<{ isBusy: boolean; error: unknown; failures: number }>();
// loseFocus tells that the form goes with the focus.
const emit = defineEmits<{ link: [address: string]; loseFocus: [] }>();

const ADDRESS_EXAMPLE = rawText('https://….atlassian.net/wiki/spaces/KEY/pages/123456/Title');
const address = shallowRef('');
const form = useTemplateRef<HTMLFormElement>('form');

onBeforeUnmount(() => {
  if (form.value?.contains(document.activeElement)) emit('loseFocus');
});
</script>

<template>
  <form ref="form" class="inline-form" @submit.prevent="emit('link', address)">
    <p class="muted"><AppText :text="text('dri.confluencePages.linkHint')" /></p>
    <div class="input-row">
      <BaseTextInput v-model="address" type="url" :label="text('dri.confluencePages.pageUrlLabel')" :placeholder="ADDRESS_EXAMPLE" />
      <BaseButton :label="text('dri.confluencePages.linkPage')" variant="primary" size="regular" type="submit" :is-busy="isBusy" />
    </div>
    <BaseErrorMessage :key="failures" :error="error" />
  </form>
</template>
