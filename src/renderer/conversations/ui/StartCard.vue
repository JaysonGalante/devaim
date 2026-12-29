<script setup lang="ts">
import { useId } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseCard } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';

// What devaim asks in a conversation where nothing was said. The user can also answer with a message of their own.
const emit = defineEmits<{ start: [] }>();

const titleId = useId();
</script>

<template>
  <BaseCard :title="text('conversations.startCard.title')" :title-id="titleId" :title-level="2">
    <p><AppText :text="text('conversations.startCard.text')" /></p>
    <div><BaseButton :label="text('conversations.startCard.start')" variant="primary" @click="emit('start')" /></div>
  </BaseCard>
</template>
