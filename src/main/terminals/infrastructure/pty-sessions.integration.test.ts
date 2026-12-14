import assert from 'node:assert/strict';
import os from 'node:os';
import { describe, it } from 'node:test';
import { createPtySessions } from './pty-sessions.ts';

const SHORT_LAUNCH = { command: 'true', args: [], cwd: os.tmpdir(), cols: 80, rows: 24 };
const IGNORED_EVENTS = { onData: () => {}, onExit: () => {} };

describe('createPtySessions', () => {
  it('starts no terminal once closed, so that none outlives the quit of devaim', () => {
    const terminals = createPtySessions();
    terminals.close();

    const act = () => terminals.start('project:shell', SHORT_LAUNCH, IGNORED_EVENTS);

    assert.throws(act, { message: 'devaim is quitting: the terminal project:shell does not start.' });
  });
});
