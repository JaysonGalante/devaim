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
