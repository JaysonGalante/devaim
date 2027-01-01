import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, shallowRef } from 'vue';
import { useAnswerGuard } from '#renderer/conversations/index.ts';
import type { PermissionAnswer, QuickPromptContextChoice, QuickPromptSettings, QuickPromptView } from '#shared/contract';
import { injectQuickPrompts } from './ports.ts';
import { changeQuickPrompt, quickPromptQuery } from './queries.ts';

export function useQuickPrompt(id: string) {
  const quickPrompts = injectQuickPrompts();
  const data = { queryClient: useQueryClient(), quickPrompts };
  const query = useQuery(quickPromptQuery(data, id));
  const error = shallowRef<unknown>(null);
  const pending = shallowRef<string | null>(null);
  const { isAnswering, answerOnce } = useAnswerGuard();

  return {
    view: query.data,
    error: computed(() => error.value ?? query.error.value),
    pending: computed(() => pending.value),
    isAnswering,
    send,
    choose,
    save,
    retrySave,
    answer,
    deletePrompt,
    readFile,
    previewHandoff,
    sendHandoff,
    stop,
  };

  async function act<Result>(name: string, operation: () => Promise<Result>): Promise<Result | undefined> {
    if (pending.value !== null) return;
    pending.value = name;
    error.value = null;
    try {
      return await operation();
    } catch (reason) {
      error.value = reason;
    } finally {
      if (pending.value === name) pending.value = null;
    }
  }

  function change<Result extends QuickPromptView | null>(name: string, operation: () => Promise<Result>) {
    return act(name, () => changeQuickPrompt(data, id, operation));
  }

  async function send(message: string, submissionId: string): Promise<void> {
    await change('send', () => quickPrompts.sendQuickPrompt(id, message, submissionId));
  }

  async function stop(): Promise<void> {
    // Stop can interrupt the first send while OpenCode is still starting.
    if (pending.value === 'send') {
      try {
        await quickPrompts.stopQuickPrompt(id);
      } catch (reason) {
        error.value = reason;
      }
    } else await act('stop', () => quickPrompts.stopQuickPrompt(id));
  }

  function choose(choice: QuickPromptContextChoice) {
    return change('context', () => quickPrompts.chooseQuickPromptContext(id, choice));
  }

  function save(settings: QuickPromptSettings) {
    return change('settings', () => quickPrompts.updateQuickPromptSettings(id, settings));
  }

  function retrySave() {
    return change('retry-save', () => quickPrompts.retryQuickPromptSave(id));
  }

  function answer(requestId: string, reply: PermissionAnswer) {
    return answerOnce(async () => {
      await act('permission', () => quickPrompts.answerQuickPromptPermission(id, requestId, reply));
      return error.value === null;
    });
  }

  function deletePrompt() {
    return act('delete', () => quickPrompts.deleteQuickPrompt(id));
  }

  function readFile(citation: string) {
    return act('file', () => quickPrompts.readQuickPromptFile(id, citation));
  }

  function previewHandoff() {
    return act('handoff-preview', () => quickPrompts.previewQuickPromptHandoff(id));
  }

  function sendHandoff(handoffId: string) {
    return act('handoff', () => quickPrompts.addQuickPromptToProject({ promptId: id, handoffId }));
  }
}
