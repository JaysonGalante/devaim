import { type ChildProcess, execFileSync, spawnSync } from 'node:child_process';

const EXIT_POLL_MS = 50;
const EXIT_TIMEOUT_MS = 5_000;

export async function killProcessTree(rootProcess: ChildProcess): Promise<void> {
  const processIds = freezeProcessTree(rootProcess);
  for (const processId of processIds) sendSignal(processId, 'SIGKILL');
  await waitForExit(processIds);
}

export async function endProcesses(processIds: number[]): Promise<void> {
  const runningIds = processIds.filter(isProcessAlive);
  for (const processId of runningIds) sendSignal(processId, 'SIGKILL');
  await waitForExit(runningIds);
}

export function listProcessTree({ pid }: ChildProcess): number[] {
  if (pid === undefined) return [];
  const childIdsByParentId = readChildIdsByParentId();
  const processIds = [pid];
  for (const processId of processIds) processIds.push(...(childIdsByParentId.get(processId) ?? []));
  return processIds;
}

export function isProcessAlive(processId: number): boolean {
  try {
    process.kill(processId, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function readProcessStart(processId: number): string | null {
  const { stdout } = spawnSync('ps', ['-o', 'lstart=', '-p', String(processId)], { encoding: 'utf8' });
  return stdout?.trim() || null;
}

function freezeProcessTree(rootProcess: ChildProcess) {
  const frozenIds = new Set<number>();
  let unfrozenIds = listProcessTree(rootProcess);
  while (unfrozenIds.length > 0) {
    for (const processId of unfrozenIds) {
      sendSignal(processId, 'SIGSTOP');
      frozenIds.add(processId);
    }
    unfrozenIds = listProcessTree(rootProcess).filter((processId) => !frozenIds.has(processId));
  }
  return [...frozenIds];
}

function readChildIdsByParentId() {
  const childIdsByParentId = new Map<number, number[]>();
  for (const line of execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n')) {
    const [processId, parentId] = line.trim().split(/\s+/).map(Number);
    if (processId === undefined || parentId === undefined) continue;
    childIdsByParentId.set(parentId, [...(childIdsByParentId.get(parentId) ?? []), processId]);
  }
  return childIdsByParentId;
}

function sendSignal(processId: number, signal: NodeJS.Signals) {
  try {
    process.kill(processId, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

async function waitForExit(processIds: number[]) {
  const deadline = Date.now() + EXIT_TIMEOUT_MS;
  while (processIds.some(isProcessAlive)) {
    if (Date.now() > deadline) throw new Error(`Processes ${processIds.filter(isProcessAlive).join(', ')} survived a SIGKILL.`);
    await new Promise((resolve) => setTimeout(resolve, EXIT_POLL_MS));
  }
}
