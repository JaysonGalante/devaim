import type { McpServerDraft, McpServerDraftProblem, McpServerSummary } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

// Why the last save of a form of Settings → Connectors failed: the main process refused a field, which the form marks
// and focuses, or the save threw an error.
export type ServerFormFailure =
  | { readonly kind: 'refused'; readonly problem: McpServerDraftProblem }
  | { readonly kind: 'failed'; readonly error: unknown };

// A form that adds an MCP server or edits one: why its last save failed, until it saves again, how many saves failed, so
// that a screen reader says each failure, even in the same words, and whether a save runs.
export interface ServerFormState {
  readonly failure: ServerFormFailure | null;
  readonly failures: number;
  readonly isSaving: boolean;
}

// The form that adds an MCP server, with the line that says which server the last add added.
export interface AddServerFormState extends ServerFormState {
  readonly status: Text | null;
}

// The form that edits an MCP server, in place of its card. Each form shown has its own id, so that the end of a save
// shows only in the form it came from.
export interface EditServerFormState extends ServerFormState {
  readonly id: number;
  readonly name: string;
}

// How the last change of the list of servers ended: a save or a deletion that worked, or a deletion that failed.
export type ConnectorsOutcome = { readonly kind: 'done'; readonly message: Text } | { readonly kind: 'failed'; readonly error: unknown };

// A button of the card of an MCP server.
export type ServerButton = 'logIn' | 'edit' | 'delete';

// What the card of an MCP server shows: whether it is remote or local, on or off, how to sign in to it, whether
// devaim can change it, and else where to change it.
export interface ServerCard {
  readonly kind: Text;
  readonly state: { readonly label: Text; readonly tone: 'success' | 'neutral' };
  readonly hasLogIn: boolean;
  readonly isEditable: boolean;
  readonly source: Text | null;
}

// A form that has saved nothing yet.
export const IDLE_SERVER_FORM: ServerFormState = { failure: null, failures: 0, isSaving: false };

// What the form that adds an MCP server holds as it shows.
export const NEW_MCP_SERVER: McpServerDraft = { name: '', target: '' };

export function describeServerCard(server: McpServerSummary): ServerCard {
  return {
    kind: text(server.type === 'remote' ? 'settings.connectors.remote' : 'settings.connectors.local'),
    state: server.isEnabled
      ? { label: text('settings.connectors.on'), tone: 'success' }
      : { label: text('settings.connectors.off'), tone: 'neutral' },
    hasLogIn: server.canAuthenticate,
    isEditable: server.isEditable,
    source: describeServerSource(server),
  };
}

// What the form that edits an MCP server holds as it shows: its name, and the URL or the command that starts it, as
// written in the config.
export function toMcpServerDraft(server: McpServerSummary): McpServerDraft {
  return { name: server.name, target: server.editTarget ?? '' };
}

// Whether the list read holds an MCP server that devaim can still edit under that name: the form that edits one closes
// once it is gone, or changed outside devaim so that devaim no longer can.
export function isEditableServer(servers: readonly McpServerSummary[], name: string): boolean {
  return servers.some((server) => server.name === name && server.isEditable);
}

// Where the focus goes once an MCP server is deleted, as in the old section: to the first button of the server that
// takes its place, or of the last one when it was the last, or to the list when that server has no button or the list
// is empty.
export function chooseFocusAfterDeletion(
  servers: readonly McpServerSummary[],
  deletedIndex: number,
): { readonly name: string; readonly button: ServerButton } | null {
  const server = servers[Math.min(Math.max(0, deletedIndex), servers.length - 1)];
  if (!server) return null;
  if (server.canAuthenticate) return { name: server.name, button: 'logIn' };
  if (server.isEditable) return { name: server.name, button: 'edit' };
  return null;
}

function describeServerSource(server: McpServerSummary): Text | null {
  if (server.origin === 'Claude Code') return text('settings.connectors.claudeCodeServer');
  if (server.isEditable) return null;
  return server.sourcePath
    ? text('settings.connectors.otherConfigServer', { path: server.sourcePath })
    : text('settings.connectors.otherConfigServerUnknown');
}
