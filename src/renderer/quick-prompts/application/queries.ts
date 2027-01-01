import { type QueryClient, queryOptions } from '@tanstack/vue-query';
import { markStale, runChange, write } from '#renderer/shared/cache/index.ts';
import type { QuickPromptSummary, QuickPromptView } from '#shared/contract';
import type { QuickPromptGateway } from './ports.ts';

interface PromptData {
  queryClient: QueryClient;
  quickPrompts: QuickPromptGateway;
}

const LIST = ['quick-prompts', 'list'] as const;
const detail = (id: string) => ['quick-prompts', 'detail', id] as const;

export function quickPromptList(quickPrompts: QuickPromptGateway) {
  return queryOptions({ queryKey: LIST, queryFn: () => quickPrompts.listQuickPrompts(), staleTime: Infinity });
}

export function quickPromptQuery({ queryClient, quickPrompts }: PromptData, id: string) {
  return queryOptions({
    queryKey: detail(id),
    staleTime: Infinity,
    queryFn: async () => {
      const read = await quickPrompts.readQuickPrompt(id);
      const current = queryClient.getQueryData<QuickPromptView | null>(detail(id));
      return current === null || (current && current.revision > read.revision) ? current : read;
    },
  });
}

export function connectQuickPrompts(data: PromptData): () => void {
  return data.quickPrompts.onQuickPromptChanged(({ id, view }) => {
    acceptPrompt(data, id, view);
  });
}

export async function changeQuickPrompt<Result extends QuickPromptView | null>(
  data: PromptData,
  id: string | null,
  change: () => Promise<Result>,
): Promise<Result> {
  const view = await runChange(change, () => markStale(data.queryClient, id ? [detail(id), LIST] : [LIST]));
  if (view) acceptPrompt(data, view.prompt.id, view);
  return view;
}

function acceptPrompt(data: PromptData, id: string, view: QuickPromptView | null): void {
  const client = data.queryClient;
  const key = quickPromptQuery(data, id).queryKey;
  const current = client.getQueryData(key);
  if (view && (current === null || (current && current.revision > view.revision))) return;
  write(client, key, view);
  if (view && !view.isInHistory) return;
  client.setQueryData<QuickPromptSummary[]>(LIST, (list) => {
    if (!list) return list;
    const old = list.find((item) => item.id === id);
    if (view && old === view.prompt) return list;
    const others = list.filter((item) => item.id !== id);
    return view ? [view.prompt, ...others].toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : others;
  });
  if (client.isFetching({ queryKey: LIST })) void markStale(client, [LIST]);
}
