import type { Conversation, ConversationEntry, EndedTurn } from '#shared/contract';

// Since when the agent of a conversation works, and waits for the user, as ISO dates. Null when it does not.
export interface ConversationActivity {
  // The work goes on from its start after an answer of the user.
  readonly workingSince: string | null;
  readonly waitingSince: string | null;
}

export const RESTING_ACTIVITY: ConversationActivity = { workingSince: null, waitingSince: null };

// The activity once the conversation changed. It stays the same object when the agent does the same.
export function followActivity(
  activity: ConversationActivity,
  { isWorking, requests }: Pick<Conversation, 'isWorking' | 'requests'>,
  now: string,
): ConversationActivity {
  const isWaiting = requests.length > 0;
  if (isWorking === (activity.workingSince !== null) && isWaiting === (activity.waitingSince !== null)) return activity;
  return {
    workingSince: isWorking ? (activity.workingSince ?? now) : null,
    waitingSince: isWaiting ? (activity.waitingSince ?? now) : null,
  };
}

// How a turn ended, from the last entry of its conversation.
export function describeEndedTurn(last: ConversationEntry | undefined, endedAt: string): EndedTurn {
  if (last?.kind === 'stopped-run') return { endedAt, outcome: 'stopped' };
  return { endedAt, outcome: last?.kind === 'failed-run' ? 'failed' : 'succeeded' };
}
