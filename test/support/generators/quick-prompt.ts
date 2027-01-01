import type { QuickPromptSummary } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateQuickPrompt(overrides: Partial<QuickPromptSummary> = {}): QuickPromptSummary {
  const number = generateNumber();
  return {
    id: `prompt-${number}`,
    title: `Question ${number}`,
    originProjectId: null,
    context: { kind: 'none' },
    settings: { model: null, variant: null, isAutoMode: false },
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}
