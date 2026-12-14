import { setTimeout } from 'node:timers/promises';
import { runCommand } from './run-command.ts';

export const STOP_GRACE_MS = 1_500;
const PROCESS_LIST_TIMEOUT_MS = 1_000;
const END_POLL_MS = 20;

export async function endProcessTree({
  leaderId,
  sendStopSignal,
  hasExited,
}: {
  leaderId: number;
  sendStopSignal(): void;
  hasExited(): boolean;
}): Promise<void> {
  const groupIds = await listProcessGroupIds(leaderId);
  sendStopSignal();
  const graceEndsAt = performance.now() + STOP_GRACE_MS;
  while (!hasExited() || groupIds.some(isProcessGroupRunning)) {
    if (performance.now() >= graceEndsAt) {
      killProcessGroups(groupIds);
      return;
    }
    await setTimeout(END_POLL_MS);
  }
}

export async function listProcessGroupIds(leaderId: number): Promise<number[]> {
  try {
    const psOutput = await runCommand('ps', ['-A', '-o', 'pid=,ppid=,pgid='], { timeoutMs: PROCESS_LIST_TIMEOUT_MS });
    return [...new Set([leaderId, ...listTreeGroupIds(parseProcesses(psOutput), leaderId)])];
  } catch (error) {
    console.warn(`Only the process group ${leaderId} can be killed: ps failed (${(error as Error).message}).`);
    return [leaderId];
  }
}

export function signalProcessGroup(groupId: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-groupId, signal);
    return true;
  } catch (error) {
    if (['ESRCH', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) return false;
    throw error;
  }
}

function isProcessGroupRunning(groupId: number) {
  return signalProcessGroup(groupId, 0);
}

function killProcessGroups(groupIds: number[]) {
  for (const groupId of groupIds) signalProcessGroup(groupId, 'SIGKILL');
}

function listTreeGroupIds(processes: Array<{ id: number; parentId: number; groupId: number }>, leaderId: number) {
  const treeIds = new Set([leaderId]);
  for (const treeId of treeIds) for (const { id, parentId } of processes) if (parentId === treeId) treeIds.add(id);
  return processes.filter(({ id }) => treeIds.has(id)).map(({ groupId }) => groupId);
}

function parseProcesses(psOutput: string) {
  return psOutput
    .trim()
    .split('\n')
    .flatMap((line) => {
      const [id, parentId, groupId] = line.trim().split(/\s+/).map(Number);
      return id && parentId !== undefined && groupId ? [{ id, parentId, groupId }] : [];
    });
}
