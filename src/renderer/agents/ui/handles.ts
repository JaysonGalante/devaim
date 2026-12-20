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
