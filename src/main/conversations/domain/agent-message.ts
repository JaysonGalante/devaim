import { isUtf8 } from 'node:buffer';
import { buildFirstMessage } from '#main/projects/domain/project-brief.ts';
import type { CommandChoice, Conversation, DraftFile, MessageDraft } from '#shared/contract';
import { isUnstarted } from '#shared/conversation-changes.ts';
import { UserFacingError } from '#shared/errors.ts';

// A message for the agent, with what comes with it.
export interface AgentMessage {
  text: string;
  // What the user wrote, when devaim added something to the text. The conversation shows it alone.
  writtenText?: string;
  files?: MessageFile[];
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

// What the user can answer with files alone, such as a picture.
const ANSWER_IN_FILES = 'See the files that come with this message.';
const STARTING_COMMAND = /^\/(\S+)(?:\s+([\s\S]*))?$/;
// The first bytes of the files that the models read, besides text.
const READ_FORMATS: ReadonlyArray<{ mimeType: string; isStartOf(content: Buffer): boolean }> = [
  { mimeType: 'image/png', isStartOf: (content) => content.subarray(0, 4).toString('latin1') === '\x89PNG' },
  { mimeType: 'image/jpeg', isStartOf: (content) => content.subarray(0, 3).toString('latin1') === '\xff\xd8\xff' },
  { mimeType: 'image/gif', isStartOf: (content) => content.subarray(0, 4).toString('latin1') === 'GIF8' },
  {
    mimeType: 'image/webp',
    isStartOf: (content) => content.subarray(0, 4).toString('latin1') === 'RIFF' && content.subarray(8, 12).toString('latin1') === 'WEBP',
  },
  { mimeType: 'application/pdf', isStartOf: (content) => content.subarray(0, 5).toString('latin1') === '%PDF-' },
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

// The name of a file can lie, and the window does not always know the type, so the content tells it. A model gets a text of any
// language as plain text.
function findMimeType(name: string, bytes: Buffer): string {
  const format = READ_FORMATS.find(({ isStartOf }) => isStartOf(bytes));
  if (format) return format.mimeType;
  if (isUtf8(bytes) && !bytes.includes(0)) return 'text/plain';
  throw new UserFacingError('errors.agents.fileUnsupported', { file: name });
}
