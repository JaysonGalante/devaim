import type { ServerButton } from '../../domain/connectors.ts';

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
