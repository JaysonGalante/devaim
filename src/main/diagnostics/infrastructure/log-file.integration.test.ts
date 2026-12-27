import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createLog } from '../application/log.ts';
import { createLogFile } from './log-file.ts';

function readLogs(directory: string): Record<string, string> {
  return Object.fromEntries(
    fs
      .readdirSync(directory)
      .sort()
      .map((name) => [name, fs.readFileSync(path.join(directory, name), 'utf8')]),
  );
}

describe('createLogFile', () => {
  it('makes its folder and its file for the user only, and adds each line at the end, also after a restart', () => {
    const directory = path.join(createTemporaryDirectory(), 'user-data', 'logs');

    createLogFile({ directory }).append('first\n');
    createLogFile({ directory }).append('second\n');

    assert.deepEqual(readLogs(directory), { 'devaim.log': 'first\nsecond\n' });
    assert.deepEqual(
      [directory, path.join(directory, 'devaim.log')].map((entry) => (fs.statSync(entry).mode & 0o777).toString(8)),
      ['700', '600'],
    );
  });

  it('keeps the last lines in two files that never pass the limit, and loses the oldest', () => {
    const directory = createTemporaryDirectory();
    const file = createLogFile({ directory, maxBytes: 12 });

    for (const line of ['one', 'two', 'three', 'four', 'five', 'six']) file.append(`${line}\n`);

    assert.deepEqual(readLogs(directory), { 'devaim.log': 'five\nsix\n', 'devaim.old.log': 'three\nfour\n' });
  });

  it('fills a file up to the limit, counted in bytes', () => {
    const directory = createTemporaryDirectory();
    const file = createLogFile({ directory, maxBytes: 9 });

    // 5 bytes, then 5 for 3 characters, then 4.
    for (const line of ['abcd', 'éé', 'abc']) file.append(`${line}\n`);

    assert.deepEqual(readLogs(directory), { 'devaim.log': 'éé\nabc\n', 'devaim.old.log': 'abcd\n' });
  });

  itParam(
    'holds 1 MB: 5 bytes more than ${value.size} make a new file, ${value.isNew}',
    [
      { size: 1024 * 1024 - 5, isNew: false },
      { size: 1024 * 1024 - 4, isNew: true },
    ],
    ({ size, isNew }) => {
      const directory = createTemporaryDirectory();
      fs.writeFileSync(path.join(directory, 'devaim.log'), Buffer.alloc(size, 'x'));

      createLogFile({ directory }).append('last\n');

      assert.equal(fs.existsSync(path.join(directory, 'devaim.old.log')), isNew);
    },
  );

  it('writes an entry longer than the limit in a new file', () => {
    const directory = createTemporaryDirectory();

    createLogFile({ directory, maxBytes: 4 }).append('longer\n');

    assert.deepEqual(readLogs(directory), { 'devaim.log': 'longer\n' });
  });

  it('keeps devaim going when its folder cannot be made', () => {
    const directory = path.join(createTemporaryDirectory(), 'logs');
    fs.writeFileSync(directory, 'a file with the name of the folder');
    const log = createLog({ file: createLogFile({ directory }), secrets: { remove: (text) => text }, now: () => new Date() });

    log.write('error', 'boom');

    assert.equal(fs.readFileSync(directory, 'utf8'), 'a file with the name of the folder');
  });
});
