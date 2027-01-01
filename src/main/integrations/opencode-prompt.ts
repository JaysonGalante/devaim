import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  type AgentCommand,
  type AgentMessage,
  type MessageFile,
  buildDeliveryMessageId,
} from '#main/conversations/domain/agent-message.ts';
import { findMention } from '#shared/message-mentions.ts';
import { buildMessageMetadata } from './opencode-conversation.ts';

export const implementationMessageId = (id: string): string => `msg_${id}`;

// A message as OpenCode takes it. The directory is the one of the project.
export function buildPrompt({ text, writtenText, request, deliveryId, files = [], skillId }: AgentMessage, directory: string) {
  return {
    text,
    // A retry of the same approval does not enqueue a second message. Do not steer a turn already in progress.
    ...(request?.kind === 'implement-plan' && { id: implementationMessageId(request.implementationId), delivery: 'queue' as const }),
    ...(deliveryId && { id: buildDeliveryMessageId(deliveryId), delivery: 'queue' as const }),
    ...(files.length > 0 && { files: buildFiles(files, text, directory) }),
    ...(skillId !== undefined && { skills: [{ id: skillId, ...buildMention(text, `/${skillId}`) }] }),
    ...((writtenText !== undefined || request) && { metadata: buildMessageMetadata({ writtenText, request }) }),
  };
}

export function buildCommand({ name, words, files = [] }: AgentCommand, directory: string) {
  // The command writes the text, so a place in the words of the user means nothing there.
  return { name, text: words, ...(files.length > 0 && { files: buildFiles(files, '', directory) }) };
}

function buildFiles(files: readonly MessageFile[], text: string, directory: string) {
  return files.map((file) => {
    if (file.kind === 'upload') return { uri: `data:${file.mimeType};base64,${file.content}`, name: file.name };
    return { uri: pathToFileURL(path.join(directory, file.path)).href, name: file.path, ...buildMention(text, `@${file.path}`) };
  });
}

function buildMention(text: string, name: string) {
  const mention = findMention(text, name);
  return mention && { mention };
}
