<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue';
import { type InlineTerminalHandle, InlineTerminalView } from '#renderer/terminals/index.ts';
import type { McpServerDraft } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { useConnectors } from '../../application/use-connectors.ts';
import { chooseFocusAfterDeletion } from '../../domain/connectors.ts';
import ConnectorsSection from './ConnectorsSection.vue';
import type { ConnectorsSectionHandle } from './handles.ts';

// Settings → Connectors, live from the cache, which the settings view reads again each time it shows the section. The
// focus goes where the old section put it once each change ends: to Edit once the form that edits a server closes or
// saves, to Delete once a deletion is kept or fails, and to the first button of the server in the place of the one
// deleted. A failed save whose form a read closed gives it to the list, as the user chose. The form that adds a server
// empties once it added one. Log in signs in to a server in the terminal under the servers; once the sign-in ends, the
// servers are read again. The section stays mounted while another one shows, so an open form, what it holds and the
// last outcome stay, as the user approved.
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
  add,
  showEditForm,
  closeEditForm,
  save,
  remove,
  addRecommended,
  readAgain,
} = useConnectors();
const section = useTemplateRef<ConnectorsSectionHandle>('section');
const terminal = useTemplateRef<InlineTerminalHandle>('terminal');

async function addServer(draft: McpServerDraft): Promise<void> {
  if ((await add(draft)) === 'added') section.value?.clearAddForm();
}

async function cancelEdit(): Promise<void> {
  const closed = editForm.value;
  closeEditForm();
  await nextTick();
  if (closed) section.value?.focusButton(closed.name, 'edit');
}

async function saveServer(draft: McpServerDraft): Promise<void> {
  const end = await save(draft);
  await nextTick();
  // A save that failed once a read closed its form, under the focus, gives the focus to the servers, where the reason
  // of the read shows, as the user chose. A save that ends after the user went elsewhere leaves the focus there.
  if (end.kind === 'failed') section.value?.focusListIfLost();
  if (end.kind === 'saved') section.value?.focusButton(end.name, 'edit');
}

async function removeServer(name: string): Promise<void> {
  const index = servers.value?.findIndex((server) => server.name === name) ?? -1;
  const end = await remove(name);
  await nextTick();
  switch (end) {
    case 'deleted': {
      const focus = chooseFocusAfterDeletion(servers.value ?? [], index);
      if (focus) section.value?.focusButton(focus.name, focus.button);
      else section.value?.focusList();
      return;
    }
    case 'kept':
    case 'failed':
      section.value?.focusButton(name, 'delete');
      return;
    case 'ignored':
      return;
    default:
      throw new UnreachableCaseError(end);
  }
}

function logIn(name: string): void {
  void terminal.value?.run(`mcp-auth:${name}`, text('settings.connectors.logInTo', { name }));
}

function readListsAgain(): void {
  void readAgain();
}
</script>

<template>
  <ConnectorsSection
    ref="section"
    :servers="servers"
    :servers-read-error="serversReadError"
    :is-reading-servers="isReadingServers"
    :servers-read-failures="serversReadFailures"
    :recommended="recommended"
    :recommended-read-error="recommendedReadError"
    :is-reading-recommended="isReadingRecommended"
    :recommended-read-failures="recommendedReadFailures"
    :adding-recommended-id="addingRecommendedId"
    :recommended-failure="recommendedFailure"
    :recommended-failures="recommendedFailures"
    :add-form="addForm"
    :edit-form="editForm"
    :outcome="outcome"
    :outcome-count="outcomeCount"
    :is-deleting="isDeleting"
    @add="addServer"
    @add-recommended="addRecommended"
    @show-edit-form="showEditForm"
    @close-edit-form="cancelEdit"
    @save="saveServer"
    @remove="removeServer"
    @log-in="logIn"
  >
    <template #terminal>
      <InlineTerminalView ref="terminal" @exit="readListsAgain" />
    </template>
  </ConnectorsSection>
</template>
