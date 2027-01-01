import { inject, type InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const QUICK_PROMPT_METHODS = [
  'listQuickPrompts',
  'readQuickPrompt',
  'createQuickPrompt',
  'chooseQuickPromptContext',
  'updateQuickPromptSettings',
  'retryQuickPromptSave',
  'sendQuickPrompt',
  'stopQuickPrompt',
  'answerQuickPromptPermission',
  'readQuickPromptFile',
  'deleteQuickPrompt',
  'onQuickPromptChanged',
  'previewQuickPromptHandoff',
  'addQuickPromptToProject',
] as const satisfies readonly (keyof DevaimApi)[];

export type QuickPromptGateway = Pick<DevaimApi, (typeof QUICK_PROMPT_METHODS)[number]>;
export const QUICK_PROMPT_GATEWAY: InjectionKey<QuickPromptGateway> = Symbol('quick prompts');

export interface PromptDraft {
  message: string;
  submissionId?: string;
}

export interface PromptDraftStore {
  readAll(): Map<string, PromptDraft>;
  write(id: string, draft: PromptDraft): void;
  forget(id: string): void;
}

export const PROMPT_DRAFT_STORE: InjectionKey<PromptDraftStore> = Symbol('quick prompt drafts');

export function injectQuickPrompts(): QuickPromptGateway {
  const gateway = inject(QUICK_PROMPT_GATEWAY);
  if (!gateway) throw new Error('The quick prompts gateway is not provided.');
  return gateway;
}
