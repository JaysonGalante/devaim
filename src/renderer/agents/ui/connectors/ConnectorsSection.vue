<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import {
  BaseArticleCard,
  BaseAsyncContent,
  BaseCard,
  BaseErrorMessage,
  BaseSectionHeader,
  BaseStatusMessage,
} from '#renderer/shared/ui/index.ts';
import type { McpServerDraft, McpServerSummary, RecommendedConnectorSummary } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import {
  type AddServerFormState,
  type ConnectorsOutcome,
  type EditServerFormState,
  NEW_MCP_SERVER,
  toMcpServerDraft,
} from '../../domain/connectors.ts';
import type { ConnectorsSectionHandle, McpServerCardHandle, McpServerFormHandle } from './handles.ts';
import McpServerCard from './McpServerCard.vue';
import McpServerForm from './McpServerForm.vue';
import RecommendedConnectorsCard from './RecommendedConnectorsCard.vue';

// Settings → Connectors: the connectors devaim recommends, the form that adds an MCP server, then the servers, each in
// a card, or in the form that edits it, in place of its card. While one form edits a server, or a server is deleted,
// the buttons of the servers wait. One line above the servers tells how the last save or deletion ended. The servers
// and the recommended connectors stay while they are read again, their area busy, as the user approved; a read that
// failed shows its error in their place, as in the old section, drawn afresh at each failure, so that a screen reader
// says it even in the same words. The terminal slot ends the section, for the sign-ins.
const {
  servers,
  serversReadError,
  isReadingServers,
  serversReadFailures,
  recommended,
  recommendedReadError,
  isReadingRecommended,
  recommendedReadFailures,
  addingRecommendedId,
  recommendedFailure,
  recommendedFailures,
  addForm,
  editForm,
  outcome,
  outcomeCount,
  isDeleting,
} = defineProps<{
  servers: readonly McpServerSummary[] | undefined;
  serversReadError: Error | null;
  isReadingServers: boolean;
  serversReadFailures: number;
  recommended: readonly RecommendedConnectorSummary[] | undefined;
  recommendedReadError: Error | null;
  isReadingRecommended: boolean;
  recommendedReadFailures: number;
  addingRecommendedId: string | null;
  recommendedFailure: unknown;
  recommendedFailures: number;
  addForm: AddServerFormState;
  editForm: EditServerFormState | null;
  outcome: ConnectorsOutcome | null;
  outcomeCount: number;
  isDeleting: boolean;
}>();
const emit = defineEmits<{
  add: [draft: McpServerDraft];
  addRecommended: [connectorId: string];
  showEditForm: [name: string];
  closeEditForm: [];
  save: [draft: McpServerDraft];
  remove: [name: string];
  logIn: [name: string];
}>();
defineSlots<{ terminal?(): unknown }>();

const render = useText();
const list = useTemplateRef<HTMLElement>('list');
const addServerForm = useTemplateRef<McpServerFormHandle>('addServerForm');
const cards = new Map<string, McpServerCardHandle>();

function keepCard(name: string, handle: unknown): void {
  if (handle === null) cards.delete(name);
  else cards.set(name, handle as McpServerCardHandle);
}

defineExpose({
  focusButton: (name, button) => {
    if (!cards.get(name)?.focusButton(button)) list.value?.focus();
  },
  focusList: () => {
    list.value?.focus();
  },
  focusListIfLost: () => {
    const focused = document.activeElement;
    if (focused === null || focused === document.body) list.value?.focus();
  },
  clearAddForm: () => {
    addServerForm.value?.clear();
  },
} satisfies ConnectorsSectionHandle);
</script>

<template>
  <div class="settings-section">
    <BaseSectionHeader :title="text('common.connectors')" />
    <p class="muted"><AppText :text="text('settings.connectors.description')" /></p>
    <BaseAsyncContent
      :key="recommendedReadFailures"
      :is-loading="recommended === undefined && recommendedReadError === null"
      :is-busy="isReadingRecommended || addingRecommendedId !== null"
      :error="recommendedReadError"
    >
      <BaseErrorMessage :key="recommendedFailures" :error="recommendedFailure" />
      <RecommendedConnectorsCard
        v-if="recommended"
        :connectors="recommended"
        :adding-id="addingRecommendedId"
        @add="emit('addRecommended', $event)"
      />
    </BaseAsyncContent>
    <BaseCard :title="text('settings.connectors.addServerTitle')">
      <McpServerForm
        ref="addServerForm"
        :initial="NEW_MCP_SERVER"
        :state="addForm"
        has-status
        :status="addForm.status"
        :submit-label="text('settings.connectors.addServer')"
        submit-variant="default"
        @save="emit('add', $event)"
      />
    </BaseCard>
    <BaseErrorMessage :key="outcomeCount" :error="outcome?.kind === 'failed' ? outcome.error : null" />
    <BaseStatusMessage is-small :message="outcome?.kind === 'done' ? outcome.message : null" :announcement="outcomeCount" />
    <section
      ref="list"
      class="connector-table"
      tabindex="-1"
      :aria-label="render(text('settings.connectors.listLabel'))"
      :aria-busy="isReadingServers || undefined"
    >
      <BaseErrorMessage v-if="serversReadError !== null" :key="serversReadFailures" :error="serversReadError" />
      <p v-else-if="servers === undefined" class="muted"><AppText :text="text('settings.connectors.loading')" /></p>
      <p v-else-if="servers.length === 0" class="muted"><AppText :text="text('settings.connectors.empty')" /></p>
      <template v-for="server in servers" v-else :key="server.name">
        <BaseArticleCard
          v-if="editForm?.name === server.name"
          class="connector-card"
          :title="text('settings.connectors.editServerTitle', { name: server.name })"
        >
          <McpServerForm
            :label="text('settings.connectors.editServerTitle', { name: server.name })"
            :initial="toMcpServerDraft(server)"
            :state="editForm"
            :submit-label="text('common.save')"
            submit-variant="primary"
            is-cancellable
            is-focused-on-show
            @save="emit('save', $event)"
            @cancel="emit('closeEditForm')"
          />
        </BaseArticleCard>
        <McpServerCard
          v-else
          :ref="(handle) => keepCard(server.name, handle)"
          :server="server"
          :is-disabled="isDeleting || editForm !== null"
          @log-in="emit('logIn', server.name)"
          @edit="emit('showEditForm', server.name)"
          @remove="emit('remove', server.name)"
        />
      </template>
    </section>
    <slot name="terminal" />
  </div>
</template>
