import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const RUN_MARKER_VARIABLE = 'DEVAIM_E2E_ROOT';
const COMMAND_MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const COMMAND_TIMEOUT_MS = 10_000;
const INTERPRETER_NAME = /^(node|bash|sh|zsh|dash|python[\d.]*)$/i;

export interface RunProcess {
  processId: number;
  programPaths: string[];
}

interface UserProcess {
  processId: number;
  parentId: number;
  argumentList: string[];
  environment: string[] | null;
  executablePath: string | null;
  workingDirectory: string | null;
}

export function buildRunMarkerArgument(root: string): string {
  return `--devaim-e2e-root=${root}`;
}

export function listRunProcesses(root: string): RunProcess[] {
  const userProcesses = readUserProcesses();
  const runProcessIds = new Set(userProcesses.filter((userProcess) => hasRunMarker(userProcess, root)).map(({ processId }) => processId));
  for (const runProcessId of runProcessIds)
    for (const { processId, parentId } of userProcesses) if (parentId === runProcessId) runProcessIds.add(processId);
  return userProcesses
    .filter(({ processId }) => runProcessIds.has(processId) && processId !== process.pid)
    .map((userProcess) => ({ processId: userProcess.processId, programPaths: listProgramPaths(userProcess) }));
}

export function findForeignPrograms(runProcesses: RunProcess[], allowedLocations: string[]): string[] {
  const programPaths = new Set(runProcesses.flatMap(({ programPaths }) => programPaths).map(resolveRealPath));
  return [...programPaths].filter((programPath) => !allowedLocations.some((location) => isInside(programPath, location)));
}

export function listProcessIdsWorkingIn(directory: string): number[] {
  return readUserProcesses()
    .filter(({ processId, workingDirectory }) => processId !== process.pid && isInside(workingDirectory, directory))
    .map(({ processId }) => processId);
}

function hasRunMarker({ argumentList, environment }: UserProcess, root: string): boolean {
  return argumentList.includes(buildRunMarkerArgument(root)) || (environment?.includes(`${RUN_MARKER_VARIABLE}=${root}`) ?? false);
}

function listProgramPaths({ executablePath, argumentList, workingDirectory }: UserProcess): string[] {
  if (executablePath === null) return [];
  const scriptPath = INTERPRETER_NAME.test(path.basename(executablePath)) ? findScriptPath(argumentList, workingDirectory) : null;
  return scriptPath === null ? [executablePath] : [executablePath, scriptPath];
}

function findScriptPath([, firstArgument, ...otherArguments]: string[], workingDirectory: string | null): string | null {
  if (firstArgument === undefined || firstArgument.startsWith('-')) return null;
  const firstPath = path.resolve(workingDirectory ?? '/', firstArgument);
  let candidatePath = firstPath;
  for (const argument of otherArguments) {
    if (fs.existsSync(candidatePath)) return candidatePath;
    candidatePath = `${candidatePath} ${argument}`;
  }
  return fs.existsSync(candidatePath) ? candidatePath : firstPath;
}

function readUserProcesses(): UserProcess[] {
  return process.platform === 'darwin' ? readUserProcessesWithPsAndLsof() : readUserProcessesFromProc();
}

function readUserProcessesWithPsAndLsof(): UserProcess[] {
  const files = readProgramAndWorkingDirectoryWithLsof();
  return runCommand('ps', ['-A', '-ww', '-o', 'pid=,ppid=,args='])
    .split('\n')
    .flatMap((line) => {
      const match = /^\s*(\d+)\s+(\d+)\s(.*)$/.exec(line);
      if (!match) return [];
      const processId = Number(match[1]);
      return [
        {
          processId,
          parentId: Number(match[2]),
          argumentList: (match[3] ?? '').split(' ').filter(Boolean),
          environment: null,
          executablePath: files.get(processId)?.executablePath ?? null,
          workingDirectory: files.get(processId)?.workingDirectory ?? null,
        },
      ];
    });
}

function readProgramAndWorkingDirectoryWithLsof() {
  const files = new Map<number, { executablePath: string | null; workingDirectory: string | null }>();
  let current: { executablePath: string | null; workingDirectory: string | null } | undefined;
  let descriptor = '';
  for (const line of runCommand('lsof', ['-w', '-a', '-d', 'cwd,txt', '-u', String(process.getuid?.()), '-F', 'pfn']).split('\n')) {
    const [field, value] = [line[0], line.slice(1)];
    if (field === 'p') files.set(Number(value), (current = { executablePath: null, workingDirectory: null }));
    else if (field === 'f') descriptor = value;
    else if (field === 'n' && current && descriptor === 'cwd') current.workingDirectory = value;
    else if (field === 'n' && current && descriptor === 'txt') current.executablePath ??= value;
  }
  return files;
}

function readUserProcessesFromProc(): UserProcess[] {
  return fs
    .readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .flatMap((name) => {
      const status = readFile(path.join('/proc', name, 'stat'));
      if (status === null) return [];
      return [
        {
          processId: Number(name),
          parentId: Number(status.slice(status.lastIndexOf(')') + 2).split(' ')[1]),
          argumentList: (readFile(path.join('/proc', name, 'cmdline')) ?? '').split('\0').filter(Boolean),
          environment: readFile(path.join('/proc', name, 'environ'))?.split('\0') ?? null,
          executablePath: readLink(path.join('/proc', name, 'exe')),
          workingDirectory: readLink(path.join('/proc', name, 'cwd')),
        },
      ];
    });
}

function runCommand(command: string, args: string[]): string {
  const { stdout, error } = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: COMMAND_MAX_OUTPUT_BYTES,
    timeout: COMMAND_TIMEOUT_MS,
  });
  if (error) throw error;
  return stdout;
}

function readFile(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function readLink(linkPath: string): string | null {
  try {
    return fs.readlinkSync(linkPath);
  } catch {
    return null;
  }
}

function resolveRealPath(filePath: string): string {
  try {
    return fs.realpathSync(filePath);
  } catch {
    return filePath;
  }
}

function isInside(filePath: string | null, location: string): boolean {
  return filePath !== null && (filePath === location || filePath.startsWith(`${location}${path.sep}`));
}
