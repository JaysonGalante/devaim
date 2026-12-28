<script setup lang="ts">
import { nextTick, shallowRef, useId, useTemplateRef } from 'vue';
import { BaseButton, BaseCard, BaseField, BaseHint, BaseTextarea, type TextareaHandle } from '#renderer/shared/ui/index.ts';
import type { PermissionAnswer, PermissionRequest } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { describePermission, listPermissionTargets, showHiddenCharacters } from '../domain/requests.ts';

// What the agent asks to do. It never takes the focus by itself: an Enter typed in the message would allow it.
const { request, isBusy } = defineProps<{ request: PermissionRequest; isBusy: boolean }>();
const emit = defineEmits<{ answer: [answer: PermissionAnswer] }>();

const titleId = useId();
const isRefusing = shallowRef(false);
const reason = shallowRef('');
const reasonField = useTemplateRef<TextareaHandle>('reasonField');

async function askReason(): Promise<void> {
  isRefusing.value = true;
  await nextTick();
  reasonField.value?.focus();
}
</script>

<template>
  <BaseCard class="request-card tone-warning" :title="describePermission(request)" :title-id="titleId" :title-level="3">
    <template v-for="(target, index) in listPermissionTargets(request)" :key="index">
      <p v-if="target.name !== null" class="target-name muted mono">{{ target.name }}</p>
      <pre class="request-target mono">{{ target.text }}</pre>
      <BaseHint v-if="target.isLong" :message="text('conversations.permission.long')" />
    </template>
    <BaseHint
      v-if="request.allowedForAlways.length > 0"
      :message="text('conversations.permission.alwaysHint', { patterns: request.allowedForAlways.map(showHiddenCharacters).join(', ') })"
    />
    <div class="request-actions" role="group" :aria-labelledby="titleId">
      <BaseButton
        :label="text('conversations.permission.allowOnce')"
        variant="primary"
        :is-busy="isBusy"
        @click="emit('answer', { kind: 'once' })"
      />
      <BaseButton
        v-if="request.allowedForAlways.length > 0"
        :label="text('conversations.permission.always')"
        :is-busy="isBusy"
        @click="emit('answer', { kind: 'always' })"
      />
      <BaseButton
        :label="text('conversations.permission.deny')"
        :is-busy="isBusy"
        @click="emit('answer', { kind: 'denied', reason: null })"
      />
      <BaseButton
        v-if="!isRefusing"
        :label="text('conversations.permission.denyWithReason')"
        variant="quiet"
        :is-busy="isBusy"
        @click="askReason"
      />
    </div>
    <form v-if="isRefusing" class="request-reason" @submit.prevent="emit('answer', { kind: 'denied', reason: reason.trim() })">
      <BaseField :label="text('conversations.permission.reason')" is-label-muted>
        <BaseTextarea ref="reasonField" v-model="reason" rows="2" is-growing />
      </BaseField>
      <BaseButton :label="text('conversations.permission.sendReason')" type="submit" :is-busy="isBusy || reason.trim() === ''" />
    </form>
  </BaseCard>
</template>

<style scoped lang="scss">
.request-card {
  border-color: var(--tone);
}

.target-name {
  margin: 0 0 var(--space-1);
}

.request-target {
  // A part of the conversation in view, so that the buttons stay near the start of a long command.
  max-height: max(40cqh, 6rem);
  margin: 0 0 var(--space-2);
  padding: var(--space-2) var(--space-2-5);
  border-radius: var(--radius-md);
  background: var(--bg-code);
  overflow: auto;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.request-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-2);
}

.request-reason {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

.request-reason > :first-child {
  width: 100%;
}
</style>
