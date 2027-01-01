export const PROMPT_READ_TOOL = 'quick_prompt_read';
export const PROMPT_OFFER_TOOL = 'quick_prompt_offer';

export const PROMPT_OPERATIONS = ['list', 'search', 'file', 'continue', 'history', 'ticket', 'confluence'] as const;
export type PromptOperation = (typeof PROMPT_OPERATIONS)[number];
export type PromptOffer = 'context' | 'handoff';
export type PromptToolCall = { kind: 'read'; operation: PromptOperation; value: string } | { kind: 'offer'; offer: PromptOffer };

export function readPromptToolCall(value: unknown): PromptToolCall | null {
  if (!value || typeof value !== 'object') return null;
  if ('kind' in value && value.kind === 'offer' && 'offer' in value && (value.offer === 'context' || value.offer === 'handoff')) {
    return { kind: 'offer', offer: value.offer };
  }
  if (!('kind' in value) || value.kind !== 'read' || !('operation' in value) || !('value' in value)) return null;
  const operation = PROMPT_OPERATIONS.find((one) => one === value.operation);
  if (!operation || typeof value.value !== 'string' || value.value.length > 1024) return null;
  return { kind: 'read', operation, value: value.value };
}
