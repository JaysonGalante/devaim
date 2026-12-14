import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { endProcessTree, signalProcessGroup } from '#main/shared/infrastructure/process-groups.ts';
import type { TaskStopCause } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import type { Text } from '#shared/i18n/text.ts';
import { QuitInProgressError } from '../application/quit-in-progress-error.ts';
import type { TaskProcessRunner } from '../application/scheduled-tasks.ts';
import { describeStopCause } from '../domain/scheduled-task.ts';

const MAX_LOG_TAIL_BYTES = 512 * 1024;

interface Run {
  child: ChildProcessWithoutNullStreams;
  finishing: Promise<void>;
  stopCause: TaskStopCause | null;
  stopping: Promise<void> | null;
}

export function createTaskProcessRunner({
  binaryPath,
  logDirectory,
  environment,
  fetchLanguage,
}: {
  binaryPath: string;
  logDirectory: () => string;
  environment: () => Record<string, string>;
  fetchLanguage: () => Language;
}): TaskProcessRunner {
  const runs = new Map<string, Run>();
  let isClosed = false;
  const renderText = (value: Text) => createTextRenderer(fetchLanguage())(value);

  const stop = async (taskId: string, cause: TaskStopCause) => {
    const run = runs.get(taskId);
    if (run) await (run.stopping ??= stopRun(run, cause));
  };

  return {
    isRunning: (taskId) => runs.has(taskId),

    start({ taskId, args, cwd, configContent, logPath, notice }, onFinish) {
      if (isClosed) throw new QuitInProgressError();
      if (runs.has(taskId)) throw new UserFacingError('errors.scheduling.alreadyRunning');
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      const logStream = fs.createWriteStream(logPath);
      if (notice) logStream.write(`${renderText(notice)}\n\n`);
      const child = spawn(binaryPath, args, {
        cwd,
        detached: true,
        env: { ...process.env, ...environment(), OPENCODE_CONFIG_CONTENT: configContent },
      });
      const finished = Promise.withResolvers<void>();
      const run: Run = { child, finishing: finished.promise, stopCause: null, stopping: null };
      runs.set(taskId, run);
      child.stdout.pipe(logStream, { end: false });
      child.stderr.pipe(logStream, { end: false });
      const finish = (exitCode: number | null, errorMessage?: string) => {
        if (runs.get(taskId) !== run) return;
        runs.delete(taskId);
        if (errorMessage) logStream.write(`\n${errorMessage}\n`);
        if (run.stopCause) logStream.write(`\n${renderText(describeStopCause(run.stopCause))}\n`);
        logStream.end(finished.resolve);
        onFinish({ exitCode, errorMessage, stopCause: run.stopCause });
      };
      child.on('error', (error) => finish(null, error.message));
      child.on('close', (exitCode) => finish(exitCode));
    },

    stop,

    async close() {
      isClosed = true;
      await Promise.all([...runs.keys()].map((taskId) => stop(taskId, 'quit')));
    },

    buildLogPath: (taskId, startedAt) => path.join(logDirectory(), taskId, `${startedAt.replace(/[:.]/g, '-')}.log`),

    writeLog(logPath, line) {
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      fs.writeFileSync(logPath, `${renderText(line)}\n`);
    },

    readLogTail(logPath) {
      if (!fs.existsSync(logPath)) return null;
      const content = fs.readFileSync(logPath);
      return content.subarray(Math.max(0, content.length - MAX_LOG_TAIL_BYTES)).toString('utf8');
    },
  };
}

async function stopRun(run: Run, cause: TaskStopCause) {
  const { child } = run;
  const leaderId = child.pid;
  const hasExited = () => child.exitCode !== null || child.signalCode !== null;
  if (leaderId !== undefined) {
    await endProcessTree({
      leaderId,
      sendStopSignal: () => {
        if (hasExited()) return;
        run.stopCause = cause;
        signalProcessGroup(leaderId, 'SIGTERM');
      },
      hasExited,
    });
  }
  child.stdout.destroy();
  child.stderr.destroy();
  await run.finishing;
}
