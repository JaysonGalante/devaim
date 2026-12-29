import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { type TranslatableText, text } from '#shared/i18n/text.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createUserFiles } from './user-files.ts';

const MEGABYTE = 1024 * 1024;

function readFault(run: () => unknown): TranslatableText {
  try {
    run();
  } catch (error) {
    if (error instanceof UserFacingError) return error.text;
    throw error;
  }
  return assert.fail('Nothing was refused.');
}

describe('the files of the user', () => {
  it('are read up to 1 MB, through a link too', () => {
    const folder = createTemporaryDirectory();
    const content = `é${' '.repeat(MEGABYTE - 2)}`;
    fs.writeFileSync(path.join(folder, 'large'), content);
    fs.symlinkSync(path.join(folder, 'large'), path.join(folder, 'link'));

    assert.equal(createUserFiles().read(path.join(folder, 'link')), content);
  });

  itParam(
    'are refused when they are ${value.kind}',
    [
      {
        kind: 'larger',
        make: (file: string) => fs.writeFileSync(file, ' '.repeat(MEGABYTE + 1)),
        fault: text('errors.codeThemes.notATheme'),
      },
      { kind: 'a folder', make: (file: string) => fs.mkdirSync(file), fault: text('errors.codeThemes.notATheme') },
      // devaim would wait for ever for what it gives.
      { kind: 'a pipe', make: (file: string) => execFileSync('mkfifo', [file]), fault: text('errors.codeThemes.notATheme') },
      { kind: 'in Latin-1', make: (file: string) => fs.writeFileSync(file, 'été', 'latin1'), fault: text('errors.codeThemes.notUtf8') },
      {
        kind: 'in UTF-16',
        make: (file: string) => fs.writeFileSync(file, '\uFEFFété', 'utf16le'),
        fault: text('errors.codeThemes.notUtf8'),
      },
      { kind: 'gone', make: () => undefined, fault: text('errors.codeThemes.cannotRead', { code: 'ENOENT' }) },
    ],
    ({ make, fault }) => {
      const file = path.join(createTemporaryDirectory(), 'My private client');
      make(file);

      assert.deepEqual(
        readFault(() => createUserFiles().read(file)),
        fault,
      );
    },
  );

  it('are written whole, and say why they are not without the path', () => {
    const folder = createTemporaryDirectory();
    fs.mkdirSync(path.join(folder, 'taken'));
    const files = createUserFiles();

    files.write(path.join(folder, 'mine'), 'Hello');
    const fault = readFault(() => {
      files.write(path.join(folder, 'taken'), 'Hello');
    });

    assert.deepEqual([fs.readFileSync(path.join(folder, 'mine'), 'utf8'), fs.readdirSync(folder).sort()], ['Hello', ['mine', 'taken']]);
    assert.deepEqual(fault, text('errors.codeThemes.cannotWrite', { code: 'EISDIR' }));
  });
});
