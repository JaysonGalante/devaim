import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createUnmanagedTemporaryDirectory, removeTemporaryDirectory } from '#test-support/temporary.ts';
import { endProcesses, readProcessStart } from './process-tree.ts';
import { listProcessIdsWorkingIn, listRunProcesses } from './run-processes.ts';

export const RUN_DIRECTORY_PREFIX = 'devaim-e2e-';
const OWNER_FILE = 'owner.pid';

export interface RunOwner {
  processId: number;
  startedAt: string;
}

export async function createRunDirectory(): Promise<string> {
  await removeFinishedRunDirectories();
  const startedAt = readProcessStart(process.pid);
  if (startedAt === null) throw new Error('ps does not give the start time of the test process.');
  const root = createUnmanagedTemporaryDirectory(RUN_DIRECTORY_PREFIX);
  writeRunOwner(root, { processId: process.pid, startedAt });
  return root;
}

export function writeRunOwner(root: string, owner: RunOwner): void {
  fs.writeFileSync(path.join(root, OWNER_FILE), JSON.stringify(owner));
}

export function removeRunDirectory(root: string): void {
  if (!fs.existsSync(root)) return;
  const foreignProcessIds = listProcessIdsWorkingIn(root);
  if (foreignProcessIds.length > 0) {
    console.warn(`Kept ${root}: processes ${foreignProcessIds.join(', ')} work in it without the marker of its run.`);
    return;
  }
  for (const entry of fs.readdirSync(root)) if (entry !== OWNER_FILE) removeTemporaryDirectory(path.join(root, entry));
  removeTemporaryDirectory(root);
}

export async function removeFinishedRunDirectories(): Promise<void> {
  const temporaryDirectory = fs.realpathSync(os.tmpdir());
  for (const name of fs.readdirSync(temporaryDirectory).filter((entry) => entry.startsWith(RUN_DIRECTORY_PREFIX))) {
    const directory = path.join(temporaryDirectory, name);
    try {
      if (isRunFinished(directory)) await removeFinishedRunDirectory(directory);
    } catch (error) {
      console.warn(`Kept the folder of a finished run, ${directory}: ${(error as Error).message}`);
    }
  }
}

async function removeFinishedRunDirectory(directory: string): Promise<void> {
  await endProcesses(listRunProcesses(directory).map(({ processId }) => processId));
  removeRunDirectory(directory);
}

function isRunFinished(directory: string): boolean {
  const owner = readRunOwner(directory);
  return owner !== null && readProcessStart(owner.processId) !== owner.startedAt;
}

function readRunOwner(directory: string): RunOwner | null {
  try {
    const owner = JSON.parse(fs.readFileSync(path.join(directory, OWNER_FILE), 'utf8')) as Partial<RunOwner>;
    return Number.isInteger(owner.processId) && typeof owner.startedAt === 'string' ? (owner as RunOwner) : null;
  } catch {
    return null;
  }
}
