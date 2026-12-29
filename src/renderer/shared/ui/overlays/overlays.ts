import type { Text } from '#shared/i18n/text.ts';

// The size of a dialog: wide for a form or a report, narrow for a question or a short message, picture for one
// that takes the place it needs. steps is the one of BaseStepDialog: its height stays the same from one step to the next.
export type DialogSize = 'wide' | 'narrow' | 'picture' | 'steps';

// A key that does something in a dialog, as its footer shows it: "↑↓" and "Navigate".
export interface KeyHint {
  readonly keys: string;
  readonly label: Text | string;
}

// An action of BaseMenu: the id it reports when chosen, and its name. isDanger marks an action that destroys, such as
// a deletion. Id is the union of the ids, so a handler of another id does not compile.
export interface MenuItem<Id extends string> {
  readonly id: Id;
  readonly label: Text | string;
  readonly isDanger?: boolean;
}

// The template ref of BasePopover: closes its panel and gives the focus back to its button, such as once the user chose
// what the panel offers. It does nothing once the panel is closed: the user may be elsewhere.
export interface PopoverHandle {
  close(): void;
}
