import fs from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { runCommand } from './run-command.ts';

export const STOP_GRACE_MS = 1_500;
export const DEVAIM_TERMINAL_OWNER_ENV = 'DEVAIM_TERMINAL_OWNER';

const PROCESS_LIST_TIMEOUT_MS = 1_000;
const KILL_WAIT_MS = 1_000;
const END_POLL_MS = 20;

export interface ProcessOwnerMatch {
  value: string;
  isExact: boolean;
}

export interface ProcessEntry {
  id: number;
  parentId: number;
  groupId: number;
  sessionId?: number;
}

interface ProcessTargets {
  groupIds: Set<number>;
  processIds: Set<number>;
  selfGroupId: number | null;
}

export async function endProcessTree({
  leaderId,
  sendStopSignal,
  hasExited,
  ownerMatch,
}: {
  leaderId: number;
  sendStopSignal(): void;
  hasExited(): boolean;
  ownerMatch?: ProcessOwnerMatch;
}): Promise<void> {
  const targets = await collectTargets({ liveLeaderIds: [leaderId], ownerMatch });
  sendStopSignal();
  signalExtraTargets(targets, leaderId, 'SIGTERM');
  const graceEndsAt = performance.now() + STOP_GRACE_MS;
  while (!hasExited() || hasRunningTargets(targets)) {
    if (performance.now() >= graceEndsAt) {
      await mergeTargets(targets, {
        liveLeaderIds: [leaderId],
        seedProcessIds: [...targets.processIds],
        ownerMatch,
      });
      killTargets(targets);
      await waitForTargetsToEnd(targets, hasExited);
      return;
    }
    await setTimeout(END_POLL_MS);
  }
  const stragglers = await collectTargets({ exitedLeaderIds: [leaderId], ownerMatch });
  if (hasRunningTargets(stragglers)) {
    await forceStopTargets(stragglers, { exitedLeaderIds: [leaderId], ownerMatch });
  }
}

export async function endOwnedProcesses({
  exitedLeaderIds = [],
  ownerMatch,
}: {
  exitedLeaderIds?: number[];
  ownerMatch?: ProcessOwnerMatch;
}): Promise<void> {
  const targets = await collectTargets({ exitedLeaderIds, ownerMatch });
  if (!hasRunningTargets(targets)) return;
  await forceStopTargets(targets, { exitedLeaderIds, ownerMatch });
}

export async function listProcessGroupIds(leaderId: number): Promise<number[]> {
  try {
    const processes = await listAllProcesses();
    return [...new Set([leaderId, ...listTreeProcesses(processes, [leaderId]).map(({ groupId }) => groupId)])];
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

export function selectExitedLeaderSurvivors(processes: ProcessEntry[], exitedLeaderIds: number[]): ProcessEntry[] {
  const liveIds = new Set(processes.map(({ id }) => id));
  const safeExitedIds = new Set(exitedLeaderIds.filter((id) => id > 0 && id !== process.pid && !liveIds.has(id)));
  if (safeExitedIds.size === 0) return [];
  return processes.filter(
    (entry) =>
      entry.id !== process.pid &&
      (safeExitedIds.has(entry.groupId) || (entry.sessionId !== undefined && safeExitedIds.has(entry.sessionId))),
  );
}

export function parseOwnedPsOutput(psOutput: string, ownerMatch: ProcessOwnerMatch): Array<{ id: number; groupId: number }> {
  const prefix = `${DEVAIM_TERMINAL_OWNER_ENV}=`;
  return psOutput
    .trim()
    .split('\n')
    .flatMap((line) => {
      const match = /^\s*(\d+)\s+(\d+)\s+([\s\S]*)$/.exec(line);
      if (!match) return [];
      const id = Number(match[1]);
      const groupId = Number(match[2]);
      const rest = match[3] ?? '';
      if (!id || !groupId || id === process.pid) return [];
      const tokens = rest.split(/\s+/);
      const isMatched = tokens.some((token) => token.startsWith(prefix) && matchesOwnerValue(token.slice(prefix.length), ownerMatch));
      return isMatched ? [{ id, groupId }] : [];
    });
}

async function forceStopTargets(
  targets: ProcessTargets,
  options: { exitedLeaderIds?: number[]; ownerMatch?: ProcessOwnerMatch },
): Promise<void> {
  signalAllTargets(targets, 'SIGTERM');
  const graceEndsAt = performance.now() + STOP_GRACE_MS;
  while (hasRunningTargets(targets)) {
    if (performance.now() >= graceEndsAt) {
      await mergeTargets(targets, {
        exitedLeaderIds: options.exitedLeaderIds,
        seedProcessIds: [...targets.processIds],
        ownerMatch: options.ownerMatch,
      });
      killTargets(targets);
      await waitForTargetsToEnd(targets, () => true);
      return;
    }
    await setTimeout(END_POLL_MS);
  }
}

async function waitForTargetsToEnd(targets: ProcessTargets, hasExited: () => boolean): Promise<void> {
  const deadline = performance.now() + KILL_WAIT_MS;
  while ((!hasExited() || hasRunningTargets(targets)) && performance.now() < deadline) {
    await setTimeout(END_POLL_MS);
    if (hasRunningTargets(targets)) killTargets(targets);
  }
}

async function collectTargets(options: {
  liveLeaderIds?: number[];
  exitedLeaderIds?: number[];
  seedProcessIds?: number[];
  ownerMatch?: ProcessOwnerMatch;
}): Promise<ProcessTargets> {
  const targets: ProcessTargets = { groupIds: new Set(), processIds: new Set(), selfGroupId: null };
  await mergeTargets(targets, options);
  return targets;
}

async function mergeTargets(
  targets: ProcessTargets,
  {
    liveLeaderIds = [],
    exitedLeaderIds = [],
    seedProcessIds = [],
    ownerMatch,
  }: {
    liveLeaderIds?: number[];
    exitedLeaderIds?: number[];
    seedProcessIds?: number[];
    ownerMatch?: ProcessOwnerMatch;
  },
): Promise<void> {
  let processes: ProcessEntry[] = [];
  try {
    processes = await listAllProcesses();
  } catch (error) {
    if (liveLeaderIds.length > 0) {
      console.warn(`Only the process group ${liveLeaderIds[0]} can be killed: ps failed (${(error as Error).message}).`);
    }
  }
  const selfEntry = processes.find((entry) => entry.id === process.pid);
  if (selfEntry) targets.selfGroupId = selfEntry.groupId;

  const ownedEntries = ownerMatch ? await findOwnedProcesses(ownerMatch, processes) : [];
  const exitedSurvivors = selectExitedLeaderSurvivors(processes, exitedLeaderIds);
  const allSeeds = [
    ...new Set([...liveLeaderIds, ...seedProcessIds, ...ownedEntries.map(({ id }) => id), ...exitedSurvivors.map(({ id }) => id)]),
  ];
  const treeEntries = listTreeProcesses(processes, allSeeds);

  for (const leaderId of liveLeaderIds) addGroupId(targets, leaderId);
  for (const entry of [...ownedEntries, ...exitedSurvivors, ...treeEntries]) {
    addProcessId(targets, entry.id);
    addGroupId(targets, entry.groupId);
  }
}

function addProcessId(targets: ProcessTargets, id: number): void {
  if (id > 0 && id !== process.pid) targets.processIds.add(id);
}

function addGroupId(targets: ProcessTargets, groupId: number): void {
  if (groupId > 0 && groupId !== process.pid && groupId !== targets.selfGroupId) targets.groupIds.add(groupId);
}

function signalExtraTargets(targets: ProcessTargets, leaderId: number, signal: NodeJS.Signals): void {
  for (const groupId of targets.groupIds) {
    if (groupId !== leaderId) signalProcessGroup(groupId, signal);
  }
  for (const processId of targets.processIds) {
    if (processId !== leaderId) signalProcess(processId, signal);
  }
}

function signalAllTargets(targets: ProcessTargets, signal: NodeJS.Signals): void {
  for (const groupId of targets.groupIds) signalProcessGroup(groupId, signal);
  for (const processId of targets.processIds) signalProcess(processId, signal);
}

function killTargets(targets: ProcessTargets): void {
  signalAllTargets(targets, 'SIGKILL');
}

function hasRunningTargets(targets: ProcessTargets): boolean {
  for (const groupId of targets.groupIds) if (isProcessGroupRunning(groupId)) return true;
  for (const processId of targets.processIds) if (isProcessRunning(processId)) return true;
  return false;
}

function signalProcess(processId: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(processId, signal);
    return true;
  } catch (error) {
    if (['ESRCH', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) return false;
    throw error;
  }
}

function isProcessRunning(processId: number): boolean {
  return signalProcess(processId, 0);
}

function isProcessGroupRunning(groupId: number): boolean {
  return signalProcessGroup(groupId, 0);
}

async function listAllProcesses(): Promise<ProcessEntry[]> {
  const columns = process.platform === 'linux' ? 'pid=,ppid=,pgid=,sid=' : 'pid=,ppid=,pgid=';
  const psOutput = await runCommand('ps', ['-A', '-o', columns], { timeoutMs: PROCESS_LIST_TIMEOUT_MS });
  return parseProcesses(psOutput);
}

function listTreeProcesses(processes: ProcessEntry[], seedIds: number[]): ProcessEntry[] {
  const seedSet = new Set(seedIds.filter((id) => id > 0));
  if (seedSet.size === 0) return [];
  const treeIds = new Set(seedSet);
  for (const entry of processes) {
    if (entry.sessionId !== undefined && seedSet.has(entry.sessionId)) treeIds.add(entry.id);
    if (seedSet.has(entry.groupId)) treeIds.add(entry.id);
  }
  for (const treeId of treeIds) {
    for (const { id, parentId } of processes) {
      if (parentId === treeId) treeIds.add(id);
    }
  }
  return processes.filter(({ id }) => treeIds.has(id));
}

function parseProcesses(psOutput: string): ProcessEntry[] {
  return psOutput
    .trim()
    .split('\n')
    .flatMap((line) => {
      const parts = line.trim().split(/\s+/).map(Number);
      const [id, parentId, groupId, sessionId] = parts;
      if (!id || parentId === undefined || Number.isNaN(parentId) || !groupId) return [];
      return [{ id, parentId, groupId, ...(sessionId ? { sessionId } : {}) }];
    });
}

async function findOwnedProcesses(
  ownerMatch: ProcessOwnerMatch,
  processes: ProcessEntry[],
): Promise<Array<{ id: number; groupId: number }>> {
  if (process.platform === 'linux') return findOwnedProcessesLinux(ownerMatch, processes);
  try {
    const psOutput = await runCommand('ps', ['-A', '-E', '-ww', '-o', 'pid=,pgid=,command='], {
      timeoutMs: PROCESS_LIST_TIMEOUT_MS,
    });
    return parseOwnedPsOutput(psOutput, ownerMatch);
  } catch {
    return [];
  }
}

function findOwnedProcessesLinux(ownerMatch: ProcessOwnerMatch, processes: ProcessEntry[]): Array<{ id: number; groupId: number }> {
  const groupByPid = new Map(processes.map(({ id, groupId }) => [id, groupId]));
  const prefix = `${DEVAIM_TERMINAL_OWNER_ENV}=`;
  const results: Array<{ id: number; groupId: number }> = [];
  let names: string[];
  try {
    names = fs.readdirSync('/proc');
  } catch {
    return [];
  }
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    const id = Number(name);
    if (!id || id === process.pid) continue;
    let environ: string;
    try {
      environ = fs.readFileSync(`/proc/${name}/environ`, 'utf8');
    } catch {
      continue;
    }
    const entries = environ.split('\0');
    const isMatched = entries.some((entry) => entry.startsWith(prefix) && matchesOwnerValue(entry.slice(prefix.length), ownerMatch));
    if (isMatched) results.push({ id, groupId: groupByPid.get(id) ?? id });
  }
  return results;
}

function matchesOwnerValue(actual: string, ownerMatch: ProcessOwnerMatch): boolean {
  return ownerMatch.isExact ? actual === ownerMatch.value : actual.startsWith(ownerMatch.value);
}
