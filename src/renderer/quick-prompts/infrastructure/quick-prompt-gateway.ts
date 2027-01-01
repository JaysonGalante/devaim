import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { QUICK_PROMPT_METHODS, type QuickPromptGateway } from '../application/ports.ts';

export function createQuickPromptGateway(devaim: DevaimApi = window.devaim): QuickPromptGateway {
  return pickDevaimMethods(devaim, QUICK_PROMPT_METHODS);
}
