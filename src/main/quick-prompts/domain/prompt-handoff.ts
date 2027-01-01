import { createHash, randomUUID } from 'node:crypto';
import { type Token, type Tokens, marked } from 'marked';
import type { ConversationEntry, ProjectPromptHandoff, QuickPromptHandoff, QuickPromptSummary } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { readQuickPromptCitation } from '#shared/quick-prompt-citations.ts';

// A changed model, context or folder invalidates a preview, but does not change what an existing agent receives.
export function projectHandoff(promptId: string, { title, transcript }: QuickPromptHandoff): ProjectPromptHandoff {
  return { id: handoffId(promptId, transcript), title, transcript };
}

// A preview can be shared with several sessions, but OpenCode message IDs are unique across all of them.
export function createPromptDelivery({ id, title, transcript }: ProjectPromptHandoff): ProjectPromptHandoff {
  return { id, title, transcript, deliveryId: randomUUID() };
}

export function buildPromptHandoff(
  prompt: QuickPromptSummary,
  entries: readonly ConversationEntry[],
  repositoryId: string | null,
  folderId: string | null,
): QuickPromptHandoff {
  const transcript = entries
    .flatMap((entry) => {
      if (entry.kind === 'user-message') return `User: ${entry.text}`;
      if (entry.kind !== 'agent-step') return [];
      return entry.parts.flatMap((part) => (part.kind === 'text' && part.text.trim() ? `Agent: ${stripCitationLinks(part.text)}` : []));
    })
    .join('\n\n');
  if (!transcript) throw new UserFacingError('errors.quickPrompts.handoffUnavailable');
  const projectId = prompt.context.kind === 'project' ? prompt.context.projectId : null;
  const details = { title: prompt.title ?? '', transcript, projectId, repositoryId, folderId, settings: prompt.settings };
  return { id: handoffId(prompt.id, details), ...details };
}

function handoffId(promptId: string, content: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify([promptId, content]))
    .digest('hex');
}

function stripCitationLinks(markdown: string): string {
  if (!markdown.includes('[')) return markdown;
  // Use the window's Markdown grammar for nested labels such as src/app/[id]/page.tsx.
  // Keep the original formatting and skip code samples that may contain the same link.
  const parts: string[] = [];
  let offset = 0;
  void marked.walkTokens(marked.lexer(markdown, { gfm: true }), (token) => {
    const replacement = handoffLinkText(token);
    if (replacement === null) return;
    const start = markdown.indexOf(token.raw, offset);
    if (start < 0) return;
    parts.push(markdown.slice(offset, start), replacement);
    offset = start + token.raw.length;
  });
  return parts.join('') + markdown.slice(offset);
}

function handoffLinkText(token: Token): string | null {
  if (token.type === 'code' || token.type === 'codespan') return token.raw;
  if (token.type === 'def') return readQuickPromptCitation((token as Tokens.Def).href) ? '' : token.raw;
  if (token.type !== 'link' && token.type !== 'image') return null;
  const link = token as Tokens.Link | Tokens.Image;
  // Consume the entire label here, including any code spans inside it.
  link.tokens = [];
  return readQuickPromptCitation(link.href) ? link.text : link.raw;
}
