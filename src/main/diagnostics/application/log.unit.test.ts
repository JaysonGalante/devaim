import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSecretRemover } from '../domain/remove-secrets.ts';
import { createLog } from './log.ts';

const now = () => new Date('2026-12-27T13:02:11.123Z');
const PREFIX = '2026-12-27T13:02:11.123Z';

function createTestLog() {
  const written: string[] = [];
  const secrets = createSecretRemover({ homedir: '/home/ann' });
  return { written, secrets, log: createLog({ file: { append: (lines) => written.push(lines) }, secrets, now }) };
}

describe('createLog', () => {
  it('writes the parts of an entry on one line, without its secrets', () => {
    const { written, secrets, log } = createTestLog();
    secrets.remember('abcd1234');

    log.write('warning', 'Could not open', '/home/ann/shop', 'with abcd1234:', 3);

    assert.deepEqual(written, [`${PREFIX} warning Could not open ~/shop with [removed]: 3\n`]);
  });

  it('writes an error with its stack, without the secrets of its message and of its causes', () => {
    const { written, log } = createTestLog();
    const error = new Error('token=abc', { cause: new Error('https://ann:pass@github.com') });

    log.write('error', 'The sync failed:', error);

    const lines = written.join('').split('\n');
    assert.equal(lines[0], `${PREFIX} error   The sync failed: Error: token=[removed]`);
    assert.ok(lines.includes(`${PREFIX} error   caused by: Error: https://[removed]@github.com`));
    assert.ok(lines.some((line) => /^\S+ error {7}at .*log\.unit\.test\.ts/.test(line)));
  });

  it('finds a secret that a command wrote in color', () => {
    const { written, log } = createTestLog();
    const key = ['gh', 'p_AbCdEfGhIjKlMnOpQrStUv0123456789abcd'].join('');

    log.write('error', `Refused: \u001b[33m${key}\u001b[0m, Authorization: \u001b[33mBasic YW5uOnBhc3M=\u001b[0m`);

    assert.deepEqual(written, [`${PREFIX} error   Refused: [removed], Authorization: [removed]\n`]);
  });

  it('cuts a long entry, once its secrets are gone', () => {
    const { written, secrets, log } = createTestLog();
    secrets.remember('abcd1234');

    log.write('error', `${'x'.repeat(7_996)}abcd1234${'y'.repeat(100_000)}`);

    assert.deepEqual(written, [`${PREFIX} error   ${'x'.repeat(7_996)}[rem…\n`]);
  });

  it('never fails, whether the file or the value does', () => {
    const { written, log } = createTestLog();
    const hostile = new Error('never read');
    Object.defineProperty(hostile, 'stack', {
      get() {
        throw new Error('no stack');
      },
    });
    const lost = createLog({
      file: {
        append() {
          throw new Error('ENOSPC: no space left on device');
        },
      },
      secrets: { remove: (text) => text },
      now,
    });

    lost.write('error', 'boom');
    log.write('error', hostile);

    assert.deepEqual(written, []);
  });
});
