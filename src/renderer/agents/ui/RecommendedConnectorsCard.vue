<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseCard, BaseHint, BasePill } from '#renderer/shared/ui/index.ts';
import type { RecommendedConnectorSummary } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

// The connectors devaim recommends in Settings → Connectors, to drive a browser: each with what it does, and Add, or
// Added once in the config. While one is added, its Add stays focused and says it is busy, as the user approved, and
// the others wait.
const { connectors, addingId } = defineProps<{ connectors: readonly RecommendedConnectorSummary[]; addingId: string | null }>();
const emit = defineEmits<{ add: [connectorId: string] }>();
</script>

<template>
  <BaseCard :title="text('settings.connectors.recommendedTitle')">
    <BaseHint :message="text('settings.connectors.browserHint')" />
    <ul class="connector-list">
      <li v-for="connector in connectors" :key="connector.id" class="connector">
        <span class="connector-text">
          <span class="connector-name"><AppText :text="text(connector.name)" /></span>
          <span class="muted"><AppText :text="text(connector.description)" /></span>
        </span>
        <BasePill v-if="connector.isAdded" :label="text('settings.connectors.added')" tone="success" />
        <BaseButton
          v-else
          :label="text('settings.connectors.add')"
          :is-busy="addingId === connector.id"
          :disabled="addingId !== null && addingId !== connector.id"
          @click="emit('add', connector.id)"
        />
      </li>
    </ul>
  </BaseCard>
</template>
