import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildOpencodeArgs } from './opencode-command.ts';

describe('buildOpencodeArgs', () => {
  it('runs the command on a private OpenCode server, which sees the environment of devaim and ends with the command', () => {
    const args = buildOpencodeArgs(['session', 'list', '--format', 'json']);

    assert.deepEqual(args, ['session', 'list', '--format', 'json', '--standalone']);
  });
});
