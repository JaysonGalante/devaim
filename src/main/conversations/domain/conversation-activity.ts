import type { Conversation, EndedTurn } from '#shared/contract';

// Since when the agent of a conversation works, and waits for the user, as ISO dates. Null when it does not.
export interface ConversationActivity {
  // The work goes on from its start after an answer of the user.
  readonly workingSince: string | null;
  readonly waitingSince: string | null;
  // The last entry of the conversation as the work began. Null for none, and while the agent rests.
  readonly entryBefore: string | null;
}

export const RESTING_ACTIVITY: ConversationActivity = { workingSince: null, waitingSince: null, entryBefore: null };

// The activity once the conversation changed. It stays the same object when the agent does the same.
export function followActivity(
  activity: ConversationActivity,
  { isWorking, requests, entries }: Conversation,
  now: string,
): ConversationActivity {
  const isWaiting = requests.length > 0;
  const hasWorked = activity.workingSince !== null;
  if (isWorking === hasWorked && isWaiting === (activity.waitingSince !== null)) return activity;
  const findEntryBefore = () => (hasWorked ? activity.entryBefore : (entries.at(-1)?.id ?? null));
  return {
    workingSince: isWorking ? (activity.workingSince ?? now) : null,
    waitingSince: isWaiting ? (activity.waitingSince ?? now) : null,
    entryBefore: isWorking ? findEntryBefore() : null,
  };
}

// The turn that ended as the agent went from this activity to rest. Null while it works, and for a work that brought no entry, such
// as a message that OpenCode refused.
export function findEndedTurn(
  { workingSince, entryBefore }: ConversationActivity,
  { isWorking, entries }: Conversation,
  endedAt: string,
): { turn: EndedTurn; reason: string } | null {
  const last = entries.at(-1);
  if (workingSince === null || isWorking || !last || last.id === entryBefore) return null;
  if (last.kind === 'stopped-run') return { turn: { endedAt, outcome: 'stopped' }, reason: '' };
  if (last.kind === 'failed-run') return { turn: { endedAt, outcome: 'failed' }, reason: last.reason };
  return { turn: { endedAt, outcome: 'succeeded' }, reason: '' };
}
