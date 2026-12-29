import type {
  AgentStep,
  AgentText,
  AgentThought,
  ConversationEntry,
  ConversationSummary,
  FailedRun,
  FileEdit,
  StoppedRun,
  ToolCall,
  UserMessage,
} from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { canFold } from './tool-calls.ts';

// What the Agent tab shows of a conversation, from the oldest to the latest.
export type TimelineItem = UserMessage | AgentTurn | StoppedRun | FailedRun | ConversationSummary;

// What the agent said and did in a row, on one model. It holds several answers of the model, one after each call of a tool.
export interface AgentTurn extends Pick<AgentStep, 'agentName' | 'model' | 'variant'> {
  readonly kind: 'agent-turn';
  readonly id: string;
  readonly blocks: readonly TurnBlock[];
}

export type TurnBlock = AgentText | AgentThought | ToolCallGroup | EditedFile | SubAgentCall | BrokenAnswer;

// The calls in a row, which fold to one line. A call that shows by itself once it is done is alone.
export interface ToolCallGroup {
  readonly kind: 'tool-calls';
  readonly id: string;
  readonly calls: readonly ToolCall[];
}

// A file that a tool changed, which shows by itself, among the calls that fold.
export interface EditedFile {
  readonly kind: 'edited-file';
  readonly id: string;
  readonly edit: FileEdit;
}

// A sub-agent that the agent gave some work to, which shows by itself too.
export interface SubAgentCall {
  readonly kind: 'sub-agent';
  readonly id: string;
  readonly subAgentId: string;
  readonly call: ToolCall;
}

// An answer that broke off, such as on a lost connection.
export interface BrokenAnswer {
  readonly kind: 'broken-answer';
  readonly id: string;
  readonly reason: string;
}

// The turns and the blocks that did not change since the last timeline are the same objects, so that the window draws only the
// rest: a conversation can hold hundreds of turns, and changes at each word that the agent writes.
export function buildTimeline(entries: readonly ConversationEntry[], last: readonly TimelineItem[] = []): TimelineItem[] {
  const lastTurns = new Map(last.map((item) => [item.id, item]));
  return listItems(entries).map((item) => keepUnchanged(item, lastTurns.get(item.id)));
}

function listItems(entries: readonly ConversationEntry[]): TimelineItem[] {
  const items: TimelineItem[] = [];
  let steps: AgentStep[] = [];
  const endTurn = () => {
    const turn = buildTurn(steps);
    if (turn) items.push(turn);
    steps = [];
  };
  for (const entry of entries) {
    if (entry.kind === 'agent-step') {
      if (!isSameTurn(steps.at(-1), entry)) endTurn();
      steps.push(entry);
    } else {
      endTurn();
      items.push(entry);
    }
  }
  endTurn();
  return items;
}

function isSameTurn(last: AgentStep | undefined, next: AgentStep): boolean {
  return !last || (last.agentName === next.agentName && last.model === next.model && last.variant === next.variant);
}

// Null while the model has said nothing yet.
function buildTurn(steps: readonly AgentStep[]): AgentTurn | null {
  const [first] = steps;
  const blocks = steps.flatMap(listBlocks).reduce(groupToolCalls, []);
  if (!first || blocks.length === 0) return null;
  const { id, agentName, model, variant } = first;
  return { kind: 'agent-turn', id, agentName, model, variant, blocks };
}

// The ids of the texts and the thoughts are those of their step, so the blocks of a turn take the id of the step too.
function listBlocks({ id: stepId, parts, failure }: AgentStep): TurnBlock[] {
  const blocks = parts.flatMap((part): TurnBlock[] => {
    const id = `${stepId}:${part.id}`;
    switch (part.kind) {
      case 'text':
      case 'thought':
        // OpenCode begins some of them, and writes nothing in them.
        return part.text.trim() === '' ? [] : [{ ...part, id }];
      case 'tool-call':
        if (part.subAgentId !== null) return [{ kind: 'sub-agent', id, subAgentId: part.subAgentId, call: part }];
        if (part.edits.length === 0) return [{ kind: 'tool-calls', id, calls: [part] }];
        return part.edits.map((edit, rank) => ({ kind: 'edited-file', id: `${id}:${String(rank)}`, edit }));
      default:
        throw new UnreachableCaseError(part);
    }
  });
  return failure === null ? blocks : [...blocks, { kind: 'broken-answer', id: `${stepId}:failure`, reason: failure }];
}

function groupToolCalls(blocks: TurnBlock[], block: TurnBlock): TurnBlock[] {
  const last = blocks.at(-1);
  if (last?.kind !== 'tool-calls' || block.kind !== 'tool-calls') return [...blocks, block];
  if (![...last.calls, ...block.calls].every(canFold)) return [...blocks, block];
  return [...blocks.slice(0, -1), { ...last, calls: [...last.calls, ...block.calls] }];
}

function keepUnchanged(item: TimelineItem, last: TimelineItem | undefined): TimelineItem {
  if (item.kind !== 'agent-turn' || last?.kind !== 'agent-turn') return item;
  const blocks = item.blocks.map((block, index) => {
    const lastBlock = last.blocks[index];
    return lastBlock && isSameBlock(block, lastBlock) ? lastBlock : block;
  });
  return hasSameItems(blocks, last.blocks) ? last : { ...item, blocks };
}

function isSameBlock(block: TurnBlock, last: TurnBlock): boolean {
  if (block.kind === 'tool-calls' && last.kind === 'tool-calls') return block.id === last.id && hasSameItems(block.calls, last.calls);
  const lastValues = new Map(Object.entries(last));
  return Object.entries(block).every(([key, value]) => lastValues.get(key) === value);
}

function hasSameItems(items: readonly unknown[], last: readonly unknown[]): boolean {
  return items.length === last.length && items.every((item, index) => item === last[index]);
}
