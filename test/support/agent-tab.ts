import { screen } from '@testing-library/vue';
import { vi } from 'vitest';
import { nextTick } from 'vue';
import { modelsQuery } from '#renderer/agents/index.ts';
import { ConversationView } from '#renderer/conversations/index.ts';
import type { Conversation, ConversationChange, InvokeApi, Project } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { createFakeDevaim } from './fake-devaim.ts';
import { generateBranchChanges } from './generators/branch-changes.ts';
import { generateConversation } from './generators/conversation.ts';
import { generateModelInfo, generateModelList } from './generators/model-list.ts';
import { generateProject } from './generators/project.ts';
import { createScreenApp } from './screen-app.ts';

const MODELS = generateModelList({ models: ['a/one', 'a/two'].map((id) => generateModelInfo({ id, variants: [] })) });

// The Agent tab of a project whose agent answers its opening at once, unless a test says otherwise.
export async function openTab({
  conversation = {},
  calls = {},
  project: changes = {},
  isShown = true,
  canStart = true,
  language = 'en',
}: {
  conversation?: Partial<Conversation>;
  calls?: Partial<InvokeApi>;
  project?: Partial<Project>;
  isShown?: boolean;
  canStart?: boolean;
  language?: Language;
} = {}) {
  const project = generateProject({ status: 'ready', model: null, ...changes });
  let changeNumber = 1;
  const devaim = createFakeDevaim({
    openConversation: () => Promise.resolve({ conversation: generateConversation(conversation), changeNumber }),
    sendMessage: () => Promise.resolve(),
    stopAgent: () => Promise.resolve(),
    takeBackMessage: () => Promise.resolve(),
    answerPermission: () => Promise.resolve(),
    answerQuestions: () => Promise.resolve(),
    openExternal: () => Promise.resolve(),
    fetchBranches: () => Promise.resolve([]),
    fetchChanges: () => Promise.resolve(generateBranchChanges()),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(modelsQuery(devaim).queryKey, MODELS);
  const onStart = vi.fn();
  const onOpenInChanges = vi.fn();
  const onOpenChanges = vi.fn();
  let props = { project, isShown, canStart, onStart, onOpenInChanges, onOpenChanges };
  const { host, mounted } = await app.mountScreen(ConversationView, props);
  await settle();
  return {
    host,
    devaim,
    project,
    onStart,
    onOpenInChanges,
    onOpenChanges,
    update: async (next: Partial<typeof props>) => {
      props = { ...props, ...next };
      mounted.update(props);
      await settle();
    },
    // What the main process tells of the conversation.
    tell: async (...told: ConversationChange[]) => {
      const numbered = told.map((change) => ({ changeNumber: (changeNumber += 1), change }));
      devaim.emit('conversationChanged', { projectId: project.id, changes: numbered });
      await settle();
    },
    unmount: async () => {
      mounted.unmount();
      await settle();
    },
    end: async () => {
      devaim.emit('conversationEnded', { projectId: project.id });
      await settle();
    },
  };
}

// Lets what was answered reach the screen.
export async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
}

export const findField = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message the agent' });
export const findButton = (name: string) => screen.getByRole('button', { name });
export const readStatus = () => screen.getByRole('status').textContent;
export const listAlerts = () =>
  screen
    .queryAllByRole('alert')
    .map(({ textContent }) => textContent)
    .filter(Boolean);
export const readRegion = () => screen.getByRole('region', { name: 'Conversation with the agent' });
