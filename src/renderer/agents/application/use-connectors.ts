import { hashKey, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, inject, onScopeDispose, shallowRef, watch } from 'vue';
import type { McpServerDraft, McpServerSummary, RecommendedConnectorSummary } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import {
  type AddServerFormState,
  type ConnectorsOutcome,
  type EditServerFormState,
  IDLE_SERVER_FORM,
  type ServerFormFailure,
  isEditableServer,
} from '../domain/connectors.ts';
import { AGENT_GATEWAY } from './ports.ts';
import {
  addMcpServer,
  addRecommendedConnector,
  deleteMcpServer,
  mcpServersQuery,
  readConnectorsAgain,
  recommendedConnectorsQuery,
  updateMcpServer,
} from './queries.ts';

// How an add ended: the server was added, the main process refused a field, the add failed, or it was ignored while
// another add ran.
export type ServerAddEnd = 'added' | 'refused' | 'failed' | 'ignored';
// How the save of the form that edits a server ended: saved, under the name it now has, refused, failed, or ignored
// while it ran.
export type ServerSaveEnd = { readonly kind: 'saved'; readonly name: string } | { readonly kind: 'refused' | 'failed' | 'ignored' };
// How a deletion ended: deleted, kept as the user did not confirm, failed, or ignored while another one ran.
export type ServerDeletionEnd = 'deleted' | 'kept' | 'failed' | 'ignored';

export interface Connectors {
  // The MCP servers, live, why their last read failed, whether they are read, and how many reads failed, so that a
  // screen reader says each failure, even in the same words. Undefined until read once.
  readonly servers: Readonly<Ref<readonly McpServerSummary[] | undefined>>;
  readonly serversReadError: Readonly<Ref<Error | null>>;
  readonly isReadingServers: Readonly<Ref<boolean>>;
  readonly serversReadFailures: Readonly<Ref<number>>;
  // The recommended connectors, the same way.
  readonly recommended: Readonly<Ref<readonly RecommendedConnectorSummary[] | undefined>>;
  readonly recommendedReadError: Readonly<Ref<Error | null>>;
  readonly isReadingRecommended: Readonly<Ref<boolean>>;
  readonly recommendedReadFailures: Readonly<Ref<number>>;
  // The recommended connector being added, if any: the others wait for it.
  readonly addingRecommendedId: Readonly<Ref<string | null>>;
  // Why the last add of a recommended connector failed, until they are read again or another add starts, and how many
  // adds failed, so that a screen reader says each failure.
  readonly recommendedFailure: Readonly<Ref<unknown>>;
  readonly recommendedFailures: Readonly<Ref<number>>;
  readonly addForm: Readonly<Ref<AddServerFormState>>;
  // The form that edits a server, in place of its card, if any.
  readonly editForm: Readonly<Ref<EditServerFormState | null>>;
  // How the last save or deletion ended, and how many ended, so that a screen reader says each, even in the same words.
  readonly outcome: Readonly<Ref<ConnectorsOutcome | null>>;
  readonly outcomeCount: Readonly<Ref<number>>;
  // While a server is deleted, the main process asking the user first: the buttons of the servers wait for it.
  readonly isDeleting: Readonly<Ref<boolean>>;
  readonly add: (draft: McpServerDraft) => Promise<ServerAddEnd>;
  readonly showEditForm: (name: string) => void;
  readonly closeEditForm: () => void;
  readonly save: (draft: McpServerDraft) => Promise<ServerSaveEnd>;
  readonly remove: (name: string) => Promise<ServerDeletionEnd>;
  readonly addRecommended: (connectorId: string) => Promise<void>;
  // Reads the servers and the recommended connectors again, such as once a sign-in to a server ends.
  readonly readAgain: () => Promise<void>;
}

// The MCP servers and the recommended connectors of Settings → Connectors, which the settings view reads again each
// time it shows the section, and their changes, as the old section made them. The changes are called as they are, with
// the state of the screen kept here: an add, a save and a deletion can run at once, while useMutation() follows its
// last call only. The main process refuses a draft it cannot read, such as a web address without https://: the form
// says why, on the field. A change that fails reads the servers and the recommended connectors again.
export function useConnectors(): Connectors {
  const agents = inject(AGENT_GATEWAY);
  if (!agents) throw new Error('The agents gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const data = { queryClient, agents };
  const {
    data: servers,
    error: serversReadError,
    isFetching: isReadingServers,
    errorUpdateCount: serversReadFailures,
  } = useQuery(mcpServersQuery(agents));
  // The connectors hold message keys: TypeScript gives up on useQuery() of their query options (TS2590), not on the
  // same options written out.
  const recommendedQuery = recommendedConnectorsQuery(agents);
  const {
    data: recommended,
    error: recommendedReadError,
    isFetching: isReadingRecommended,
    errorUpdateCount: recommendedReadFailures,
  } = useQuery({ queryKey: recommendedQuery.queryKey, queryFn: () => agents.listRecommendedConnectors() });
  const addingRecommendedId = shallowRef<string | null>(null);
  const recommendedFailure = shallowRef<unknown>(null);
  const recommendedFailures = shallowRef(0);
  const addForm = shallowRef<AddServerFormState>({ ...IDLE_SERVER_FORM, status: null });
  const editForm = shallowRef<EditServerFormState | null>(null);
  const outcome = shallowRef<ConnectorsOutcome | null>(null);
  const outcomeCount = shallowRef(0);
  const isDeleting = shallowRef(false);
  let lastFormId = 0;

  // An add that fails reads the recommended connectors again before it ends: the reason shows until the next read
  // ends, as the old section showed it in place of the connectors until it read them again. An add that works writes
  // them, which is no read.
  const recommendedHash = hashKey(recommendedQuery.queryKey);
  onScopeDispose(
    queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.query.queryHash !== recommendedHash) return;
      const isReadEnd = (event.action.type === 'success' && event.action.manual !== true) || event.action.type === 'error';
      if (isReadEnd) recommendedFailure.value = null;
    }),
  );

  // The form that edits a server closes once a read no longer holds it as a server devaim can edit, and once a read
  // fails, as the user approved: the error shows in place of the servers and of the form.
  watch(servers, (list) => {
    const shown = editForm.value;
    if (list && shown && !isEditableServer(list, shown.name)) editForm.value = null;
  });
  watch(serversReadError, (error) => {
    if (error !== null) editForm.value = null;
  });

  function report(next: ConnectorsOutcome): void {
    outcome.value = next;
    outcomeCount.value += 1;
  }

  // A failed save shows in the form it came from. Once that form is gone, closed by the user or by a read, the line
  // above the servers says why the save failed, as the user approved. A refused field then says nothing: its draft is
  // gone with its form.
  function failSave(formId: number, failure: ServerFormFailure): void {
    const shown = editForm.value;
    if (shown?.id === formId) editForm.value = { ...shown, failure, failures: shown.failures + 1, isSaving: false };
    else if (failure.kind === 'failed') report(failure);
  }

  function failAdd(failure: ServerFormFailure): void {
    addForm.value = { ...addForm.value, failure, failures: addForm.value.failures + 1, isSaving: false };
  }

  return {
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
    add: async (draft) => {
      if (addForm.value.isSaving) return 'ignored';
      addForm.value = { ...addForm.value, failure: null, status: null, isSaving: true };
      try {
        const problem = await addMcpServer(data, draft);
        if (problem) {
          failAdd({ kind: 'refused', problem });
          return 'refused';
        }
      } catch (error) {
        failAdd({ kind: 'failed', error });
        return 'failed';
      }
      editForm.value = null;
      outcome.value = null;
      addForm.value = { ...addForm.value, isSaving: false, status: text('settings.connectors.serverAdded', { name: draft.name.trim() }) };
      return 'added';
    },
    showEditForm: (name) => {
      lastFormId += 1;
      editForm.value = { ...IDLE_SERVER_FORM, id: lastFormId, name };
      outcome.value = null;
    },
    closeEditForm: () => {
      editForm.value = null;
    },
    save: async (draft) => {
      const shown = editForm.value;
      if (!shown || shown.isSaving) return { kind: 'ignored' };
      editForm.value = { ...shown, failure: null, isSaving: true };
      try {
        const problem = await updateMcpServer(data, shown.name, draft);
        if (problem) {
          failSave(shown.id, { kind: 'refused', problem });
          return { kind: 'refused' };
        }
      } catch (error) {
        failSave(shown.id, { kind: 'failed', error });
        return { kind: 'failed' };
      }
      const name = draft.name.trim();
      editForm.value = null;
      report({ kind: 'done', message: text('settings.connectors.serverSaved', { name }) });
      return { kind: 'saved', name };
    },
    remove: async (name) => {
      if (isDeleting.value) return 'ignored';
      isDeleting.value = true;
      outcome.value = null;
      try {
        if (!(await deleteMcpServer(data, name))) return 'kept';
        report({ kind: 'done', message: text('settings.connectors.serverDeleted', { name }) });
        return 'deleted';
      } catch (error) {
        report({ kind: 'failed', error });
        return 'failed';
      } finally {
        isDeleting.value = false;
      }
    },
    addRecommended: async (connectorId) => {
      if (addingRecommendedId.value !== null) return;
      addingRecommendedId.value = connectorId;
      recommendedFailure.value = null;
      try {
        await addRecommendedConnector(data, connectorId);
      } catch (error) {
        recommendedFailure.value = error;
        recommendedFailures.value += 1;
      } finally {
        addingRecommendedId.value = null;
      }
    },
    readAgain: () => readConnectorsAgain(queryClient),
  };
}
