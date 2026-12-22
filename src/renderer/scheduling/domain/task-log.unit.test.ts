import { describe, expect, it } from 'vitest';
import type { TaskRun } from '#shared/contract';
import { cleanLog, extendLog, hasAwaitedRunEnded } from './task-log.ts';

const BEFORE = '2026-12-21T12:00:00.000Z';
const NOW = '2026-12-22T12:00:00.000Z';

describe('hasAwaitedRunEnded', () => {
  it.each<{ is: string; lastRun: TaskRun | null; previousStart: string | undefined; hasEnded: boolean }>([
    { is: 'the first run, ended', lastRun: { status: 'succeeded', startedAt: NOW }, previousStart: undefined, hasEnded: true },
    { is: 'a run after another one, ended', lastRun: { status: 'failed', startedAt: NOW }, previousStart: BEFORE, hasEnded: true },
    { is: 'a run that goes on', lastRun: { status: 'running', startedAt: NOW }, previousStart: BEFORE, hasEnded: false },
    { is: 'the run before it', lastRun: { status: 'succeeded', startedAt: BEFORE }, previousStart: BEFORE, hasEnded: false },
    { is: 'a run missed meanwhile', lastRun: { status: 'missed', scheduledFor: NOW }, previousStart: BEFORE, hasEnded: false },
    { is: 'no run yet', lastRun: null, previousStart: undefined, hasEnded: false },
  ])('is $hasEnded when the last run is $is', ({ lastRun, previousStart, hasEnded }) => {
    expect(hasAwaitedRunEnded({ taskId: 'task-1', previousStart }, lastRun)).toBe(hasEnded);
  });
});

describe('cleanLog', () => {
  it('removes the colors and the styles meant for a terminal, and keeps the rest', () => {
    const log = '\u001b[1m\u001b[38;5;208mRelease\u001b[0m [draft]\n\u001b[?25hDone\n';

    expect(cleanLog(log)).toBe('Release [draft]\nDone\n');
  });
});

describe('extendLog', () => {
  it.each([
    { log: 'a log shown for the first time', shown: null, read: 'Line 1\n', parts: ['Line 1\n'] },
    {
      log: 'a log that grew',
      shown: ['Line 1\n', 'Line 2\n'],
      read: 'Line 1\nLine 2\nLine 3\n',
      parts: ['Line 1\n', 'Line 2\n', 'Line 3\n'],
    },
    { log: 'a log that did not change', shown: ['Line 1\n'], read: 'Line 1\n', parts: ['Line 1\n'] },
    { log: 'the log of another run', shown: ['Line 1\n'], read: 'Hello\n', parts: ['Hello\n'] },
    { log: 'a log emptied by a new run', shown: ['Line 1\n'], read: '', parts: [''] },
  ])('gives the parts of $log', ({ shown, read, parts }) => {
    expect(extendLog(shown, read)).toEqual(parts);
  });
});
