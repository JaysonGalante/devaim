import type { SessionMessageInfo } from '@opencode/client';
import { TODO_TOOL } from '#main/agents/domain/todo-tool.ts';
import type { TodoItem } from '#shared/contract';
import { dropDoneList } from '#shared/conversation-changes.ts';

// An object, so that the types ask for each status.
const STATUSES: Record<TodoItem['status'], true> = { pending: true, active: true, done: true };

// The list that the agent gives to the tool. Null for one that OpenCode refuses: the agent then tries again.
export function parseTodoList({ steps }: Record<string, unknown>): TodoItem[] | null {
  return Array.isArray(steps) && steps.every(isTodoItem) ? steps.map(({ title, status }) => ({ title, status })) : null;
}

// The list as the messages that OpenCode keeps leave it.
export function describeTodoList(messages: readonly SessionMessageInfo[]): TodoItem[] {
  return messages.reduce<TodoItem[]>((list, message) => {
    if (message.type === 'user') return dropDoneList(list);
    if (message.type !== 'assistant') return list;
    return message.content.reduce((last, part) => {
      if (part.type !== 'tool' || part.name !== TODO_TOOL || part.state.status === 'streaming') return last;
      return parseTodoList(part.state.input) ?? last;
    }, list);
  }, []);
}

function isTodoItem(value: unknown): value is TodoItem {
  const { title, status } = (value ?? {}) as Partial<Record<keyof TodoItem, unknown>>;
  return typeof title === 'string' && typeof status === 'string' && Object.hasOwn(STATUSES, status);
}
