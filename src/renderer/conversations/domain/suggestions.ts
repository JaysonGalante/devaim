import type { AgentChoice, CommandChoice, FoundFile } from '#shared/contract';

// What the user is typing at the caret that devaim can complete: a command, only at the start of a message, or a file of the project.
export interface Trigger {
  readonly kind: 'command' | 'file';
  // What comes after the "/" or the "@", up to the caret.
  readonly query: string;
  readonly start: number;
  readonly end: number;
}

export interface Completion {
  readonly text: string;
  readonly caret: number;
}

const COMMAND = /^\/(\S*)$/;
const FILE = /(?:^|[\s([{"'«])@(\S*)$/;

export function findTrigger(text: string, caret: number): Trigger | null {
  const before = text.slice(0, caret);
  const command = before.match(COMMAND)?.[1];
  if (command !== undefined) return { kind: 'command', query: command, start: 0, end: caret };
  const file = before.match(FILE)?.[1];
  return file === undefined ? null : { kind: 'file', query: file, start: caret - file.length - 1, end: caret };
}

// Those whose name starts with the query come first, then those that have it in their name.
export function filterCommands(commands: readonly CommandChoice[], query: string): CommandChoice[] {
  const wanted = query.toLowerCase();
  const matching = commands.filter(({ name }) => name.toLowerCase().includes(wanted));
  const isFirst = ({ name }: CommandChoice) => name.toLowerCase().startsWith(wanted);
  return [...matching.filter(isFirst), ...matching.filter((command) => !isFirst(command))];
}

// Puts the choice in place of what the user was typing. A space follows it, unless the user goes on inside a folder.
export function complete(text: string, { start, end }: Trigger, choice: string): Completion {
  const after = text.slice(end);
  const isFolder = choice.endsWith('/');
  // A line break is no space: the user goes on writing on the same line.
  const space = isFolder || /^[ \t]/.test(after) ? '' : ' ';
  const caret = start + choice.length + (isFolder ? 0 : 1);
  return { text: `${text.slice(0, start)}${choice}${space}${after}`, caret };
}

export function describeFile({ kind, path }: FoundFile): { name: string; folder: string } {
  const parts = path.replace(/\/$/, '').split('/');
  const name = parts.pop() ?? path;
  return { name: kind === 'folder' ? `${name}/` : name, folder: parts.join('/') };
}

// OpenCode can give an agent that is not in its list yet, just after its start.
export function findAgentName(agents: readonly AgentChoice[], agentId: string): string {
  return agents.find(({ id }) => id === agentId)?.name ?? `${agentId.charAt(0).toUpperCase()}${agentId.slice(1)}`;
}
