import type { ConversationChange } from '#shared/contract';

// Allows what the agent of a project asks for, while its auto mode is on. OpenCode refuses by itself what the config of the project
// denies, such as the command of a connector turned off, and does not ask. It knows a command by its first words only, so it can ask
// for one that runs another, such as "sh -c". The questions stay for the user.
export function createAutoMode({
  isOn,
  allow,
  show,
}: {
  isOn(): boolean;
  allow(requestId: string): Promise<void>;
  // Passes on a change that the user must see.
  show(change: ConversationChange): void;
}): { follow(change: ConversationChange): void } {
  const allowing = new Set<string>();
  return {
    follow(change) {
      if (change.kind === 'request-closed' && allowing.delete(change.requestId)) return;
      if (change.kind !== 'request-asked' || change.request.kind !== 'permission' || !isOn()) {
        show(change);
        return;
      }
      const { id } = change.request;
      allowing.add(id);
      // The user answers what devaim could not, unless the agent stopped meanwhile.
      allow(id).catch(() => {
        if (allowing.delete(id)) show(change);
      });
    },
  };
}
