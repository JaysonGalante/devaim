import { hasQueuedImplementation } from '#shared/conversation-changes.ts';
import { UserFacingError } from '#shared/errors.ts';
import { listWaitingMessages } from './opencode-conversation.ts';
import { implementationMessageId } from './opencode-prompt.ts';
import { OpencodeMessageGoneError, type OpencodeServerApi } from './opencode-server.ts';

// An inbox item does not choose its own agent. Coordinate enqueuing a plan with the app actions that can change the session's agent.
export function followImplementationRouting(
  api: Pick<OpencodeServerApi, 'session'>,
  sessionID: string,
  hasQueuedPlan: boolean,
  isImplementationActive: () => boolean,
  isAwaitingDelivery: () => boolean,
) {
  let isSending = false;
  let routeChanges = 0;
  // The prompt may have arrived even if the answer or the corresponding event was lost.
  let mayHaveQueuedPlan = hasQueuedPlan;

  return { send, changeRoute, cancel };

  async function send(sendPlan: () => Promise<void>): Promise<void> {
    if (routeChanges > 0) throw new UserFacingError('errors.agents.planRoutingChanging');
    if (isSending) throw new UserFacingError('errors.agents.planApprovalSending');
    isSending = true;
    mayHaveQueuedPlan = true;
    try {
      await sendPlan();
    } finally {
      isSending = false;
    }
  }

  async function changeRoute(change: () => Promise<void>): Promise<void> {
    assertNoQueuedImplementation(isSending);
    routeChanges += 1;
    try {
      if (mayHaveQueuedPlan) mayHaveQueuedPlan = await readQueuedImplementation(api, sessionID);
      assertNoQueuedImplementation(mayHaveQueuedPlan);
      if (isImplementationActive()) throw new UserFacingError('errors.agents.planImplementationRunning');
      assertNoQueuedImplementation(isAwaitingDelivery());
      await change();
    } finally {
      routeChanges -= 1;
    }
  }

  async function cancel(implementationId: string): Promise<boolean> {
    const messageID = implementationMessageId(implementationId);
    await api.session.inbox.cancel({ sessionID, inboxID: messageID });
    // Cancel succeeds even if delivery won the race. Check the stored message before replacing it.
    try {
      await api.session.message.get({ sessionID, messageID });
      return false;
    } catch (error) {
      if (error instanceof OpencodeMessageGoneError) return true;
      throw error;
    }
  }
}

export async function readQueuedImplementation({ session }: Pick<OpencodeServerApi, 'session'>, sessionID: string): Promise<boolean> {
  const inbox = await session.inbox.list({ sessionID });
  return hasQueuedImplementation(listWaitingMessages(inbox));
}

function assertNoQueuedImplementation(isQueued: boolean): void {
  if (isQueued) throw new UserFacingError('errors.agents.planImplementationQueued');
}
