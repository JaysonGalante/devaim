import { isUtf8 } from 'node:buffer';
import { AGENT_FIRST_PROMPT, buildFirstMessage } from '#main/projects/domain/project-brief.ts';
import type { CommandChoice, Conversation, DevaimRequest, DraftFile, MessageDraft } from '#shared/contract';
import { isUnstarted } from '#shared/conversation-changes.ts';
import { UserFacingError } from '#shared/errors.ts';

// A message for the agent, with what comes with it.
export interface AgentMessage {
  text: string;
  // An app-issued id for a queued message that may be retried after delivery.
  deliveryId?: string;
  // What the user wrote, when devaim added something to the text. The conversation shows it alone.
  writtenText?: string;
  files?: MessageFile[];
  // What the user asked with a button of devaim, which wrote the text.
  request?: DevaimRequest;
  // The skill that the text names, such as "/review".
  skillId?: string;
}

// A command of the config, which writes the message with the words that the user gives it.
export interface AgentCommand {
  name: string;
  words: string;
  files?: MessageFile[];
}

export type MessageFile =
  // Its path starts from the folder of the project.
  | { kind: 'project-file'; path: string }
  // The content is in base64.
  | { kind: 'upload'; name: string; mimeType: string; content: string };

export type OutgoingMessage = { kind: 'message'; message: AgentMessage } | { kind: 'command'; command: AgentCommand };

// What starts a conversation on the brief of the project.
export const FIRST_MESSAGE: AgentMessage = { text: AGENT_FIRST_PROMPT, request: { kind: 'start', subject: null } };

export function buildDeliveryMessageId(deliveryId: string): string {
  return `msg_${deliveryId}`;
}

// What the user can answer with files alone, such as a picture.
const ANSWER_IN_FILES = 'See the files that come with this message.';
const STARTING_COMMAND = /^\/(\S+)(?:\s+([\s\S]*))?$/;
interface ReadFormat {
  mimeType: string;
  isStartOf(content: Buffer): boolean;
}

// The first bytes of the files that the models read, besides text.
const DOCUMENT_FORMATS: readonly ReadFormat[] = [
  { mimeType: 'image/png', isStartOf: (content) => hasText(content, 0, '\x89PNG') },
  { mimeType: 'image/jpeg', isStartOf: (content) => hasText(content, 0, '\xff\xd8\xff') },
  { mimeType: 'image/gif', isStartOf: (content) => hasText(content, 0, 'GIF8') },
  { mimeType: 'image/webp', isStartOf: (content) => hasText(content, 0, 'RIFF') && hasText(content, 8, 'WEBP') },
  { mimeType: 'application/pdf', isStartOf: (content) => hasText(content, 0, '%PDF-') },
];
// Those of the videos and the sounds, which only some models read. OpenCode tells the agent when its model does not.
const PLAYED_FORMATS: readonly ReadFormat[] = [
  { mimeType: 'video/quicktime', isStartOf: (content) => hasBrand(content, /^qt/) },
  { mimeType: 'audio/mp4', isStartOf: (content) => hasBrand(content, /^M4[AB]/) },
  { mimeType: 'video/mp4', isStartOf: (content) => hasBrand(content, /^(?:iso[\w]|mp4[12]|avc1|M4V|dash|MSNV|3g[p2]|XAVC)/) },
  { mimeType: 'video/webm', isStartOf: (content) => hasText(content, 0, '\x1a\x45\xdf\xa3') && content.subarray(0, 64).includes('webm') },
  { mimeType: 'audio/wav', isStartOf: (content) => hasText(content, 0, 'RIFF') && hasText(content, 8, 'WAVE') },
  { mimeType: 'audio/ogg', isStartOf: (content) => hasText(content, 0, 'OggS') },
  { mimeType: 'audio/flac', isStartOf: (content) => hasText(content, 0, 'fLaC') },
  {
    mimeType: 'audio/mpeg',
    isStartOf: (content) => hasText(content, 0, 'ID3') || isFrameOf(content, { mask: 0xe6, bits: 0xe2 }),
  },
  { mimeType: 'audio/aac', isStartOf: (content) => isFrameOf(content, { mask: 0xf6, bits: 0xf0 }) },
];

// What the agent gets of what the user wrote. A message that starts with the name of a command runs it, and one that starts with the
// name of a skill gives it. The first message of a conversation tells the agent where the brief is, but a command writes its own text.
export function buildOutgoingMessage({ text, files }: MessageDraft, conversation: Conversation): OutgoingMessage {
  const [, name, words = ''] = text.match(STARTING_COMMAND) ?? [];
  const choice = conversation.choices.commands.find((command) => command.name === name);
  const readFiles = files.map(readDraftFile);
  const withFiles = readFiles.length > 0 && { files: readFiles };
  if (choice?.kind === 'command') return { kind: 'command', command: { name: choice.name, words, ...withFiles } };
  const isFirst = isUnstarted(conversation);
  return {
    kind: 'message',
    message: {
      text: isFirst ? buildFirstMessage(text || ANSWER_IN_FILES) : text,
      ...(isFirst && { writtenText: text }),
      ...withFiles,
      ...describeSkill(choice),
    },
  };
}

function describeSkill(choice: CommandChoice | undefined) {
  return choice && { skillId: choice.name };
}

function readDraftFile(file: DraftFile): MessageFile {
  if (file.kind === 'project-file') return file;
  const { name, content } = file;
  return { kind: 'upload', name, mimeType: findMimeType(name, Buffer.from(content, 'base64')), content };
}

function hasText(content: Buffer, start: number, text: string): boolean {
  return content.subarray(start, start + text.length).toString('latin1') === text;
}

// Such as "isom". A picture of a phone, in HEIC, starts the same way, with another brand.
function hasBrand(content: Buffer, brand: RegExp): boolean {
  return hasText(content, 4, 'ftyp') && brand.test(content.subarray(8, 12).toString('latin1'));
}

// A sound can start at once, with no header: its second byte tells which one it is.
function isFrameOf(content: Buffer, { mask, bits }: { mask: number; bits: number }): boolean {
  return content[0] === 0xff && ((content[1] ?? 0) & mask) === bits;
}

// The name of a file can lie, and the window does not always know the type, so the content tells it. A model gets a text of any
// language as plain text.
function findMimeType(name: string, bytes: Buffer): string {
  const findFormat = (formats: readonly ReadFormat[]) => formats.find(({ isStartOf }) => isStartOf(bytes))?.mimeType;
  const document = findFormat(DOCUMENT_FORMATS);
  if (document) return document;
  // A text can start with the name of a format, such as "ID3".
  if (isUtf8(bytes) && !bytes.includes(0)) return 'text/plain';
  const played = findFormat(PLAYED_FORMATS);
  if (played) return played;
  throw new UserFacingError('errors.agents.fileUnsupported', { file: name });
}
