import { runCommand } from '#main/shared/infrastructure/run-command.ts';

const PROCESS_LIST_TIMEOUT_MS = 1_000;

export async function listProcessGroupIds(leaderId: number): Promise<number[]> {
  try {
    const psOutput = await runCommand('ps', ['-A', '-o', 'pid=,ppid=,pgid='], { timeoutMs: PROCESS_LIST_TIMEOUT_MS });
    return [...new Set([leaderId, ...listTreeGroupIds(parseProcesses(psOutput), leaderId)])];
  } catch (error) {
    console.warn(`Only the process group of the terminal ${leaderId} can be killed: ps failed (${(error as Error).message}).`);
    return [leaderId];
  }
}

export function isProcessGroupRunning(groupId: number): boolean {
  return signalProcessGroup(groupId, 0);
}

export function killProcessGroups(groupIds: number[]): void {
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

function signalProcessGroup(groupId: number, signal: NodeJS.Signals | 0) {
  try {
    process.kill(-groupId, signal);
    return true;
  } catch (error) {
    if (['ESRCH', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) return false;
    throw error;
  }
}
