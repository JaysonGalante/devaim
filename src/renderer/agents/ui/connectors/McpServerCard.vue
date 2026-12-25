<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { BaseArticleCard, BaseButton, BaseHint, BasePill, type ButtonHandle } from '#renderer/shared/ui/index.ts';
import type { McpServerSummary } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { describeServerCard } from '../../domain/connectors.ts';
import type { McpServerCardHandle } from './handles.ts';

// The card of an MCP server in Settings → Connectors: its name, whether it is remote or local, the config it comes
// from, whether it is on, and its URL or command. Log in shows for a server the user signs in to, Edit and Delete for a
// server devaim can change; else a line says where to change it. The buttons wait while told, such as while a server
// is deleted or edited.
const { server, isDisabled } = defineProps<{ server: McpServerSummary; isDisabled: boolean }>();
const emit = defineEmits<{ logIn: []; edit: []; remove: [] }>();

const card = computed(() => describeServerCard(server));
const buttons = {
  logIn: useTemplateRef<ButtonHandle>('logIn'),
  edit: useTemplateRef<ButtonHandle>('edit'),
  delete: useTemplateRef<ButtonHandle>('delete'),
};

defineExpose({
  focusButton: (button) => {
    const handle = buttons[button].value;
    handle?.focus();
    return handle !== null;
  },
} satisfies McpServerCardHandle);
</script>

<template>
  <BaseArticleCard class="connector-card" :title="server.name">
    <template #actions>
      <BasePill class="kind-mcp" :label="card.kind" />
      <BasePill :label="server.origin" />
      <BasePill :label="card.state.label" :tone="card.state.tone" />
    </template>
    <template v-if="card.hasLogIn || card.isEditable" #buttons>
      <BaseButton
        v-if="card.hasLogIn"
        ref="logIn"
        :label="text('settings.connectors.logIn')"
        :disabled="isDisabled"
        @click="emit('logIn')"
      />
      <template v-if="card.isEditable">
        <BaseButton
          ref="edit"
          :label="text('common.edit')"
          :aria-label="text('settings.connectors.editLabel', { name: server.name })"
          :disabled="isDisabled"
          @click="emit('edit')"
        />
        <BaseButton
          ref="delete"
          :label="text('common.delete')"
          variant="danger-quiet"
          :aria-label="text('settings.connectors.deleteLabel', { name: server.name })"
          :disabled="isDisabled"
          @click="emit('remove')"
        />
      </template>
    </template>
    <p class="mono muted connector-target">{{ server.target }}</p>
    <BaseHint v-if="card.source !== null" :message="card.source" />
  </BaseArticleCard>
</template>
