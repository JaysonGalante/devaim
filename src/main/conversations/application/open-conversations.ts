import type { OpenedConversation } from '#shared/contract';
import type { ConversationActivity } from '../domain/conversation-activity.ts';
import type { ConversationListener, RunningAgent } from './ports.ts';

export interface OpenConversation {
  readonly agent: RunningAgent;
  // The conversation as it is now, with the number of its last change.
  readonly read: () => OpenedConversation;
  // Starts the agent again once it rests, for what it reads only when it starts. The conversation goes on.
  readonly restartOnceIdle: () => void;
  // Whether another agent takes the place of this one, now or once it rests.
  readonly hasRestart: () => boolean;
  // Stops the agent. A second call shares the stop in progress.
  readonly stop: () => Promise<void>;
  // Resolves once no stop is in progress, even after one that failed.
  readonly waitForStop: () => Promise<void>;
}

// The conversations whose agents run, one at most for each project.
export interface OpenConversations {
  // Gives the conversation of the project that is open or about to be, or else opens it, once its last agent has ended.
  open(projectId: string, start: () => Promise<OpenConversation>): Promise<OpenConversation>;
  // The conversation that is open or about to be.
  find(projectId: string): Promise<OpenConversation> | undefined;
  // Starts another agent in place of the one that runs: what comes meanwhile waits for it.
  restart(projectId: string, start: () => Promise<OpenConversation>): void;
  // What the agent of the project does. Null when none runs.
  readActivity(projectId: string): ConversationActivity | null;
  keepActivity(projectId: string, activity: ConversationActivity): void;
  // The number of the next change, in any conversation.
  numberChange(): number;
  // The agent of the project ended by itself.
  forget(projectId: string): void;
  // Resolves once the agents of the projects have ended, with the ones about to start.
  close(projectIds: string[]): Promise<void>;
  // Closes them all, and opens no other one: devaim quits.
  closeAll(): Promise<void>;
}

export function createOpenConversations({ onEnd }: Pick<ConversationListener, 'onEnd'>): OpenConversations {
  const conversations = new Map<string, Promise<OpenConversation>>();
  // The last agent of each project that is ending. Two agents never run on the same session.
  const endings = new Map<string, Promise<void>>();
  const activities = new Map<string, ConversationActivity>();
  let changeCount = 0;
  let isClosed = false;

  const remove = (projectId: string) => {
    conversations.delete(projectId);
    activities.delete(projectId);
  };

  const endOne = (projectId: string): Promise<void> => {
    const opening = conversations.get(projectId);
    if (!opening) return endings.get(projectId) ?? Promise.resolve();
    remove(projectId);
    const ending = endAgent(opening).finally(() => {
      endings.delete(projectId);
      // The agent may have worked as it started.
      activities.delete(projectId);
    });
    endings.set(projectId, ending);
    return ending;
  };

  const closeOne = async (projectId: string): Promise<void> => {
    const isOpen = conversations.has(projectId);
    try {
      await endOne(projectId);
    } finally {
      if (isOpen) onEnd(projectId);
    }
  };

  // The last agent of the project may still be ending. devaim can close the conversation meanwhile: its agent then never starts.
  const startInTurn = (projectId: string, start: () => Promise<OpenConversation>): Promise<OpenConversation> => {
    const ending = endings.get(projectId);
    if (!ending) return start();
    const opening: Promise<OpenConversation> = ending
      .catch(() => {})
      .then(() => {
        if (conversations.get(projectId) === opening) return start();
        throw new Error(`devaim closed the conversation of ${projectId} before its agent started.`);
      });
    return opening;
  };

  const open = (
    projectId: string,
    start: () => Promise<OpenConversation>,
    onFailure: (error: Error) => void = () => {},
  ): Promise<OpenConversation> => {
    const opened = conversations.get(projectId);
    if (opened) return opened;
    if (isClosed) return Promise.reject(new Error(`devaim is quitting: the agent of ${projectId} does not start.`));
    const opening = startInTurn(projectId, start);
    conversations.set(projectId, opening);
    // The next opening tries again.
    opening.catch((error: Error) => {
      if (conversations.get(projectId) !== opening) return;
      remove(projectId);
      onFailure(error);
    });
    return opening;
  };

  return {
    open: (projectId, start) => open(projectId, start),

    find: (projectId) => conversations.get(projectId),

    restart(projectId, start) {
      // The next agent starts even when the last one fails to end.
      endOne(projectId).catch(() => {});
      open(projectId, start, (error) => {
        console.warn(`Could not start the agent of ${projectId} again: ${error.message}`);
        onEnd(projectId);
      }).catch(() => {});
    },

    readActivity: (projectId) => activities.get(projectId) ?? null,
    keepActivity: (projectId, activity) => void activities.set(projectId, activity),
    numberChange: () => (changeCount += 1),

    forget(projectId) {
      remove(projectId);
      onEnd(projectId);
    },

    async close(projectIds) {
      await Promise.all(projectIds.map(closeOne));
    },

    async closeAll() {
      isClosed = true;
      // One that fails to end must not hide the others.
      await Promise.allSettled([...conversations.keys(), ...endings.keys()].map(endOne));
    },
  };
}

// An agent that could not start has nothing to end.
async function endAgent(opening: Promise<OpenConversation>): Promise<void> {
  const opened = await opening.catch(() => null);
  await opened?.agent.close();
}
