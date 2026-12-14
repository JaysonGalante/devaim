import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { TranslatableText } from '#shared/errors.ts';
import type { TaskProcessRunner } from '../application/scheduled-tasks.ts';

const MAX_LOG_TAIL_BYTES = 512 * 1024;

export function createTaskProcessRunner({
  binaryPath,
  logDirectory,
  environment,
  translateText,
}: {
  binaryPath: string;
  logDirectory: () => string;
  environment: () => Record<string, string>;
  translateText: (text: TranslatableText) => string;
}): TaskProcessRunner {
  const runningTaskIds = new Set<string>();

  return {
    isRunning: (taskId) => runningTaskIds.has(taskId),

    start({ taskId, args, cwd, configContent, logPath, notice }, onFinish) {
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      const logStream = fs.createWriteStream(logPath);
      if (notice) logStream.write(`${translateText(notice)}\n\n`);
      const child = spawn(binaryPath, args, { cwd, env: { ...process.env, ...environment(), OPENCODE_CONFIG_CONTENT: configContent } });
      runningTaskIds.add(taskId);
      child.stdout.pipe(logStream, { end: false });
      child.stderr.pipe(logStream, { end: false });
      const finish = (exitCode: number | null, errorMessage?: string) => {
        if (!runningTaskIds.delete(taskId)) return;
        if (errorMessage) logStream.write(`\n${errorMessage}\n`);
        logStream.end();
        onFinish(exitCode, errorMessage);
      };
      child.on('error', (error) => finish(null, error.message));
      child.on('close', (exitCode) => finish(exitCode));
    },

    buildLogPath: (taskId, startedAt) => path.join(logDirectory(), taskId, `${startedAt.replace(/[:.]/g, '-')}.log`),

    readLogTail(logPath) {
      if (!fs.existsSync(logPath)) return null;
      const content = fs.readFileSync(logPath);
      return content.subarray(Math.max(0, content.length - MAX_LOG_TAIL_BYTES)).toString('utf8');
    },
  };
}
