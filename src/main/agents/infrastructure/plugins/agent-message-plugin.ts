import fs from 'node:fs';
import path from 'node:path';
import type { OpenCodeEvent, SessionGetOutput, SessionPromptInput, SessionPromptOutput } from '@opencode/client';
import type { AgentMessage, AgentMessageAnswer } from '../../domain/agent-message.ts';

// A plugin of OpenCode that takes the messages of devaim inside the agent of a project, and queues them in its session
// (domain/agent-message.ts). OpenCode runs a copy of this file, alone: it can only import Node modules, and types.

// The variable that gives the agent its inbox, the folder where devaim leaves the messages.
export const AGENT_INBOX_VARIABLE = 'DEVAIM_AGENT_INBOX';

// The files of a message share its id. The plugin renames the first to the second, so that only one takes it.
export const MESSAGE_EXTENSION = '.json';
export const TAKEN_EXTENSION = '.taken';
export const ANSWER_EXTENSION = '.answer';

// The error of a message that no session can take: the user deleted them all, and has not written in a new one.
export const NO_SESSION_ERROR = 'no-session';

const OWNER_FILE = 'owner';
const READ_INTERVAL_MS = 250;
const FOLLOWED_TYPES = [
  'session.inbox.enqueued',
  'session.inbox.delivered',
  'session.inbox.cancelled',
  'session.execution.interrupted',
] as const;

type FollowedType = (typeof FOLLOWED_TYPES)[number];
type EventOf<Type extends FollowedType> = Pick<Extract<OpenCodeEvent, { type: Type }>, 'type' | 'data'>;
export type FollowedEvent = { [Type in FollowedType]: EventOf<Type> }[FollowedType];

export interface AgentSessions {
  get(session: { sessionID: string }): Promise<Pick<SessionGetOutput, 'parentID'>>;
  prompt(message: Pick<SessionPromptInput, 'id' | 'sessionID' | 'text'>): Promise<Pick<SessionPromptOutput, 'id'>>;
}

export interface AgentContext {
  event: { subscribe(options: { types: readonly string[]; signal: AbortSignal }): AsyncIterable<FollowedEvent> };
  session: AgentSessions;
}

interface WaitingMessage {
  id: string;
  sessionID: string;
  text: string;
}

// What the plugin knows of the user and of the messages.
export interface FollowedUser {
  // The session that the user wrote in last.
  sessionId: string | null;
  // The messages that OpenCode keeps until the agent can read them, by id.
  waiting: Map<string, WaitingMessage>;
  // The ids of those that devaim sent.
  sentIds: Set<string>;
}

export default {
  id: 'devaim.agent-messages',
  setup({ event, session }: AgentContext): () => void {
    const inbox = process.env[AGENT_INBOX_VARIABLE];
    if (!inbox) return () => {};
    claimInbox(inbox);
    const user = shareFollowedUser(inbox);
    const subscription = new AbortController();
    const followUser = async () => {
      for await (const followed of event.subscribe({ types: FOLLOWED_TYPES, signal: subscription.signal })) {
        await reactToEvent(session, user, followed).catch(() => {});
      }
    };
    followUser().catch(() => {});
    const timer = setInterval(() => takeMessages(inbox, (message) => queueMessage(session, user, message)), READ_INTERVAL_MS);
    return () => {
      subscription.abort();
      clearInterval(timer);
    };
  },
};

export function createFollowedUser(): FollowedUser {
  return { sessionId: null, waiting: new Map(), sentIds: new Set() };
}

// OpenCode loads a copy of this module for each folder that it opens. They all follow the same user.
function shareFollowedUser(inbox: string): FollowedUser {
  const shared = globalThis as unknown as Record<string, FollowedUser | undefined>;
  return (shared[`devaim.agent-messages:${inbox}`] ??= createFollowedUser());
}

export async function reactToEvent(sessions: AgentSessions, user: FollowedUser, { type, data }: FollowedEvent): Promise<void> {
  switch (type) {
    case 'session.inbox.enqueued':
      return followMessage(sessions, user, data);
    case 'session.inbox.delivered':
    // The user took the message back, such as with /undo.
    case 'session.inbox.cancelled':
      user.waiting.delete(data.inboxID);
      return;
    case 'session.execution.interrupted':
      return resumeAgent(sessions, user, data);
    default:
      // UnreachableCaseError is code of devaim, which this file cannot import.
      throw new Error(`No reaction to ${String(type satisfies never)}.`);
  }
}

// The user, devaim or OpenCode itself wrote in a session, such as OpenCode once a command of the background ends.
async function followMessage(
  sessions: AgentSessions,
  user: FollowedUser,
  { sessionID, inboxID, item }: EventOf<'session.inbox.enqueued'>['data'],
): Promise<void> {
  if (item.type !== 'user') return;
  user.waiting.set(inboxID, { id: inboxID, sessionID, text: item.payload.text });
  const session = await findSession(sessions, sessionID);
  // The session of a sub-agent has a parent.
  if (session && !session.parentID) user.sessionId = sessionID;
}

// The user stopped the agent, such as by refusing a permission or dismissing a question. The message of devaim can still
// wait then. The same message, queued again, starts the agent.
async function resumeAgent(
  sessions: AgentSessions,
  user: FollowedUser,
  { sessionID, reason }: EventOf<'session.execution.interrupted'>['data'],
): Promise<void> {
  if (reason !== 'user') return;
  const message = [...user.waiting.values()].find((one) => one.sessionID === sessionID && user.sentIds.has(one.id));
  if (!message) return;
  // The copies of the other folders see the stop too: only one queues the message.
  user.sentIds.delete(message.id);
  await sessions.prompt(message);
}

export async function queueMessage(
  sessions: AgentSessions,
  user: FollowedUser,
  { sessionId, text }: AgentMessage,
): Promise<AgentMessageAnswer> {
  try {
    // The user can have deleted the session that they wrote in last.
    const isLastSessionThere = user.sessionId !== null && (await findSession(sessions, user.sessionId)) !== null;
    const sessionID = isLastSessionThere ? user.sessionId : sessionId;
    if (sessionID === null) return { error: NO_SESSION_ERROR };
    const { id } = await sessions.prompt({ sessionID, text });
    user.sentIds.add(id);
    return { error: null };
  } catch (error) {
    return { error: describeError(error) };
  }
}

function findSession(sessions: AgentSessions, sessionID: string): Promise<Pick<SessionGetOutput, 'parentID'> | null> {
  return sessions.get({ sessionID }).catch(() => null);
}

function describeError(error: unknown): string {
  return (error as { message?: string } | null)?.message || String(error);
}

// An OpenCode that the agent runs in its shell gets the same config and the same inbox. The messages are not for it: the
// first process that opens the inbox owns it.
function claimInbox(inbox: string): void {
  try {
    fs.writeFileSync(path.join(inbox, OWNER_FILE), String(process.pid), { flag: 'wx' });
  } catch {
    // Another process owns it, or another copy of this one.
  }
}

function takeMessages(inbox: string, queue: (message: AgentMessage) => Promise<AgentMessageAnswer>): void {
  for (const name of listOwnFiles(inbox)) {
    if (name.endsWith(MESSAGE_EXTENSION)) void takeMessage(path.join(inbox, path.basename(name, MESSAGE_EXTENSION)), queue);
  }
}

// The files of the inbox, or none when another process owns it. devaim empties the inbox when the agent starts again.
function listOwnFiles(inbox: string): string[] {
  try {
    const isOwner = fs.readFileSync(path.join(inbox, OWNER_FILE), 'utf8') === String(process.pid);
    return isOwner ? fs.readdirSync(inbox) : [];
  } catch {
    return [];
  }
}

async function takeMessage(file: string, queue: (message: AgentMessage) => Promise<AgentMessageAnswer>): Promise<void> {
  try {
    fs.renameSync(`${file}${MESSAGE_EXTENSION}`, `${file}${TAKEN_EXTENSION}`);
  } catch {
    // devaim took it back, or the copy of another folder takes it.
    return;
  }
  try {
    const answer = await queue(JSON.parse(fs.readFileSync(`${file}${TAKEN_EXTENSION}`, 'utf8')) as AgentMessage);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(answer));
    fs.renameSync(`${file}.tmp`, `${file}${ANSWER_EXTENSION}`);
  } catch {
    // The agent starts again, on an inbox that devaim emptied. devaim says that the message was not taken.
  }
}
