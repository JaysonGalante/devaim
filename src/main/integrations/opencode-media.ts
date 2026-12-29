import type { SessionInboxInfo, SessionMessageInfo } from '@opencode/client';
import type { MediaContent } from '#main/conversations/application/ports.ts';
import type { ConversationMedia } from '#shared/contract';
import { findMediaKind } from '#shared/media-types.ts';
import { OpencodeMessageGoneError, type OpencodeServerApi } from './opencode-server.ts';
import { isSessionOfAgent } from './opencode-sub-agents.ts';

type SentFile = NonNullable<Extract<SessionMessageInfo, { type: 'user' }>['files']>[number];
type ToolCallContent = Extract<Extract<SessionMessageInfo, { type: 'assistant' }>['content'][number], { type: 'tool' }>;
type SessionReader = Pick<OpencodeServerApi, 'session'>;
type ToolOutput = Extract<ToolCallContent['state'], { status: 'completed' }>['content'];

// Where OpenCode keeps a call of a tool.
export interface CallPlace {
  sessionID: string;
  assistantMessageID: string;
  id: string;
}

// The content of a file that a tool gives is in its address.
const HELD_CONTENT = /^data:[^,]*,/;
const IN_BASE64 = /^data:[^,]*;base64,/;

// The id of a media file tells where OpenCode keeps it: the session, the message, then the call of the tool that gave it, then its rank
// there.
const buildId = (...parts: string[]) => parts.map(encodeURIComponent).join('/');

export function describeSentMedia(
  { sessionID, messageID }: { sessionID: string; messageID: string },
  { mime, name }: SentFile,
  rank: number,
): ConversationMedia | null {
  const kind = findMediaKind(mime);
  return kind && { kind, id: buildId(sessionID, messageID, String(rank)), name: name ?? null };
}

export function listToolMedia(
  { sessionID, assistantMessageID, id }: CallPlace,
  output: readonly ToolOutput[number][] = [],
): ConversationMedia[] {
  return output.flatMap((part, rank) => {
    const kind = part.type === 'file' && part.uri.startsWith('data:') ? findMediaKind(part.mime) : null;
    return kind && part.type === 'file'
      ? [{ kind, id: buildId(sessionID, assistantMessageID, id, String(rank)), name: part.name ?? null }]
      : [];
  });
}

// Null when neither the agent of this session nor its sub-agents hold it, such as after the user took back the message.
export async function readMedia(api: SessionReader, agentSessionID: string, mediaId: string): Promise<MediaContent | null> {
  const [sessionID, messageID, ...place] = readId(mediaId);
  if (!sessionID || !messageID || !(await isSessionOfAgent(api, sessionID, agentSessionID))) return null;
  const message = await findMessage(api, sessionID, messageID);
  const file = message && findFile(message, place);
  return file && findMediaKind(file.mimeType) ? file : null;
}

function readId(mediaId: string): string[] {
  try {
    return mediaId.split('/').map(decodeURIComponent);
  } catch {
    return [];
  }
}

async function findMessage({ session }: SessionReader, sessionID: string, messageID: string) {
  // A message that waits is not one of the session yet.
  const waiting = (await session.inbox.list({ sessionID })).find(({ id }) => id === messageID);
  if (waiting) return waiting;
  try {
    return await session.message.get({ sessionID, messageID });
  } catch (error) {
    if (error instanceof OpencodeMessageGoneError) return null;
    throw error;
  }
}

function findFile(message: SessionInboxInfo | SessionMessageInfo, place: string[]): MediaContent | null {
  const rank = Number(place.at(-1));
  if (message.type === 'user') {
    const file = ('payload' in message ? message.payload : message).files?.[rank];
    return file && place.length === 1 ? { mimeType: file.mime, content: Buffer.from(file.data, 'base64') } : null;
  }
  if (message.type !== 'assistant' || place.length !== 2) return null;
  const call = message.content.find((part) => part.type === 'tool' && part.id === place[0]);
  // A tool that failed can give files too, such as a last screenshot.
  const output = call?.type === 'tool' && (call.state.status === 'completed' || call.state.status === 'error') ? call.state.content : [];
  const file = output?.[rank];
  return file?.type === 'file' && HELD_CONTENT.test(file.uri) ? { mimeType: file.mime, content: readContent(file.uri) } : null;
}

function readContent(address: string): Buffer {
  const content = address.replace(HELD_CONTENT, '');
  if (IN_BASE64.test(address)) return Buffer.from(content, 'base64');
  try {
    return Buffer.from(decodeURIComponent(content));
  } catch {
    // A drawing can hold a "%" of its own, as in width="100%".
    return Buffer.from(content);
  }
}
