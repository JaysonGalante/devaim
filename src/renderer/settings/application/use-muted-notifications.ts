import type { Ref } from 'vue';
import type { NotificationKind } from '#shared/contract';
import { useSetting } from './use-setting.ts';

export interface MutedNotifications {
  // The kinds of notification the settings mute, or those the user chose while they are saved. Undefined until the
  // settings are read.
  readonly mutedKinds: Readonly<Ref<readonly NotificationKind[] | undefined>>;
  // Why the last change was not saved, until the user turns a switch again.
  readonly error: Readonly<Ref<Error | null>>;
  readonly setMuted: (kind: NotificationKind, isMuted: boolean) => void;
}

// The kinds of notification the user mutes, and the switch of one kind, saved at once. A change starts from the kinds
// shown, with a change still being saved: a second switch turned before the first is saved keeps the first.
export function useMutedNotifications(): MutedNotifications {
  const { value: mutedKinds, error, change } = useSetting('mutedNotificationKinds');

  return {
    mutedKinds,
    error,
    setMuted: (kind, isMuted) => {
      // The switches show once the settings are read: before, there is nothing to start from.
      if (mutedKinds.value === undefined) return;
      const otherKinds = mutedKinds.value.filter((mutedKind) => mutedKind !== kind);
      change(isMuted ? [...otherKinds, kind] : otherKinds);
    },
  };
}
