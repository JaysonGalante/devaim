import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { logConsole } from './log-console.ts';

describe('logConsole', () => {
  it('writes each warning and each error to the log, and still prints them', () => {
    const written: unknown[][] = [];
    const printed: unknown[][] = [];
    const error = new Error('boom');
    const console = {
      warn: (...parts: unknown[]) => printed.push(['warn', ...parts]),
      error: (...parts: unknown[]) => printed.push(['error', ...parts]),
    };

    logConsole({ write: (level, ...parts) => written.push([level, ...parts]) }, console);
    console.warn('The update check failed:', error);
    console.error('No room left', 3);

    assert.deepEqual(
      { written, printed },
      {
        written: [
          ['warning', 'The update check failed:', error],
          ['error', 'No room left', 3],
        ],
        printed: [
          ['warn', 'The update check failed:', error],
          ['error', 'No room left', 3],
        ],
      },
    );
  });
});
