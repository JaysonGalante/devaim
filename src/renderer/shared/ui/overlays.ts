import type { Text } from '#shared/i18n/text.ts';

// The width of a dialog: wide for a form or a report, narrow for a question or a short message.
export type DialogSize = 'wide' | 'narrow';

// An action of BaseMenu: the id it reports when chosen, and its name. isDanger marks an action that destroys, such as
// a deletion. Id is the union of the ids, so a handler of another id does not compile.
export interface MenuItem<Id extends string> {
  readonly id: Id;
  readonly label: Text | string;
  readonly isDanger?: boolean;
}
