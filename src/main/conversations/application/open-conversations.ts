import type { Conversation } from '#shared/contract';
import type { RunningAgent } from './ports.ts';

export interface OpenConversation {
  readonly agent: RunningAgent;
  // The conversation as it is now: it changes with each event of the agent.
  readonly read: () => Conversation;
  // Starts the agent again once it rests, for what it reads only when it starts. The conversation goes on.
  readonly restartOnceIdle: () => void;
}

// The conversations whose agents run, one at most for each project.
export interface OpenConversations {
  // Gives the conversation of the project that is open or about to be, or else opens it, once its last agent has ended.
  open(projectId: string, start: () => Promise<OpenConversation>): Promise<OpenConversation>;
  // The conversation that is open or about to be.
  find(projectId: string): Promise<OpenConversation> | undefined;
  // Opens it again at once: what comes meanwhile waits for the new agent.
  reopen(projectId: string, start: () => Promise<OpenConversation>): Promise<OpenConversation>;
  // Forgets a conversation whose agent ended by itself.
  forget(projectId: string): void;
  // Resolves once the agents of the projects have ended, with the ones about to start.
  close(projectIds: string[]): Promise<void>;
  // Closes them all, and opens no other one: devaim quits.
  closeAll(): Promise<void>;
}

export function createOpenConversations(): OpenConversations {
  const conversations = new Map<string, Promise<OpenConversation>>();
  // The last agent of each project that is ending. Two agents never run on the same session.
  const endings = new Map<string, Promise<void>>();
  let isClosed = false;

  const closeOne = (projectId: string): Promise<void> => {
    const opening = conversations.get(projectId);
    if (!opening) return endings.get(projectId) ?? Promise.resolve();
    conversations.delete(projectId);
    const ending = endAgent(opening).finally(() => void endings.delete(projectId));
    endings.set(projectId, ending);
    return ending;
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

  const open = (projectId: string, start: () => Promise<OpenConversation>): Promise<OpenConversation> => {
    const opened = conversations.get(projectId);
    if (opened) return opened;
    if (isClosed) return Promise.reject(new Error(`devaim is quitting: the agent of ${projectId} does not start.`));
    const opening = startInTurn(projectId, start);
    conversations.set(projectId, opening);
    // The next opening tries again.
    opening.catch(() => {
      if (conversations.get(projectId) === opening) conversations.delete(projectId);
    });
    return opening;
  };

  return {
    open,

    find: (projectId) => conversations.get(projectId),

    reopen(projectId, start) {
      // The next agent starts even when the last one fails to end.
      closeOne(projectId).catch(() => {});
      return open(projectId, start);
    },

    forget: (projectId) => void conversations.delete(projectId),

    async close(projectIds) {
      await Promise.all(projectIds.map(closeOne));
    },

    async closeAll() {
      isClosed = true;
      // One that fails to end must not hide the others.
      await Promise.allSettled([...conversations.keys(), ...endings.keys()].map(closeOne));
    },
  };
}

// An agent that could not start has nothing to end.
async function endAgent(opening: Promise<OpenConversation>): Promise<void> {
  const opened = await opening.catch(() => null);
  await opened?.agent.close();
}
