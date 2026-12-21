import type { ServerButton } from '../domain/connectors.ts';

// What Settings → Local models asks of its section through its template ref: to give the focus to the field of the
// model to download, such as once a download is cancelled, or to the Cancel of the download of a model, such as when
// the user asks again for a model that is downloading.
export interface LocalModelsSectionHandle {
  focusName(): void;
  focusCancel(name: string): void;
}

// What Settings → Model providers asks of its section through its template ref: to give the focus to the title of the
// card of the Claude plan, once the agents are connected or disconnected.
export interface ModelProvidersSectionHandle {
  focusClaudeTitle(): void;
}

// What the sign-in dialog of a provider asks of the form of a method through its template ref: to give the focus to
// its first field shown, as the form shows, or to a field, such as one the user must fill in.
export interface SignInFormHandle {
  focusFirst(): void;
  focusField(fieldKey: string): void;
}

// What the sign-in dialog of a provider asks of the step that waits for the browser: to give the focus to the field of
// the code to paste, or to Copy code, as the step shows.
export interface SignInWaitHandle {
  focusCode(): void;
  focusCopy(): void;
}

// What the view of the sign-in dialog asks of the dialog through its template ref: to give the focus to a field of the
// form, such as one the user must fill in.
export interface ProviderSignInDialogHandle {
  focusField(fieldKey: string): void;
}

// What Settings → Connectors asks of its section through its template ref: to give the focus to a button of the card
// of a server, or to the list when that card or button is gone, such as once the form that edits the server closes, or
// once a server is deleted; to give it to the list only when it fell to the page, such as once a read closed the form
// that had it; or to empty the form that adds a server, once it added one.
export interface ConnectorsSectionHandle {
  focusButton(name: string, button: ServerButton): void;
  focusList(): void;
  focusListIfLost(): void;
  clearAddForm(): void;
}

// What the section of Settings → Connectors asks of the card of a server: to give the focus to one of its buttons.
// Tells whether the card has that button.
export interface McpServerCardHandle {
  focusButton(button: ServerButton): boolean;
}

// What the section of Settings → Connectors asks of the form that adds a server: to empty it, once it added one.
export interface McpServerFormHandle {
  clear(): void;
}
