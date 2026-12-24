<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseCard, BaseErrorMessage, BasePill, BaseSwitch } from '#renderer/shared/ui/index.ts';
import type { ConnectorSummary } from '#shared/contract';
import { rawText, text } from '#shared/i18n/text.ts';

// The connectors that the agent of a project can use, each with the switch that turns it off for this project. They stay
// while they are read again, and when that fails, with the reason above them.
const { connectors, readError, readFailures, changeError } = defineProps<{
  // Undefined until read once.
  connectors: readonly ConnectorSummary[] | undefined;
  readError: unknown;
  readFailures: number;
  changeError: unknown;
}>();
const emit = defineEmits<{ setEnabled: [connectorId: string, isEnabled: boolean] }>();
</script>

<template>
  <BaseCard :title="text('common.connectors')" :title-level="2">
    <p class="muted"><AppText :text="text('bug.dashboard.connectorsHint')" /></p>
    <BaseErrorMessage :key="readFailures" :error="readError" />
    <BaseErrorMessage :error="changeError" is-scrolled-to />
    <p v-if="connectors?.length === 0" class="muted"><AppText :text="text('bug.dashboard.noConnector')" /></p>
    <ul v-else-if="connectors" class="connector-list">
      <li v-for="connector in connectors" :key="connector.id">
        <BaseSwitch
          :model-value="connector.enabled"
          :label="connector.name"
          :hint="text('bug.dashboard.connectorHint', { description: text(connector.description), origin: text(connector.origin) })"
          is-listed
          @update:model-value="emit('setEnabled', connector.id, $event)"
        >
          <template #before>
            <BasePill :class="`kind-${connector.kind}`" :label="rawText(connector.kind.toUpperCase())" />
          </template>
        </BaseSwitch>
      </li>
    </ul>
    <p v-else-if="readError === null" class="muted"><AppText :text="text('bug.dashboard.loadingConnectors')" /></p>
  </BaseCard>
</template>
