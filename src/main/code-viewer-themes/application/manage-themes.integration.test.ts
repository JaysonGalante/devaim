import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import type { CodeViewerTheme } from '#shared/contract';
import { changePaletteColor } from '#shared/code-viewer-themes/palette.ts';
import { BUILT_IN_THEMES } from '#shared/code-viewer-themes/built-in-themes.ts';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { createScriptedConfirmation, createScriptedFileDialogs, createTestSettings } from '#test-support/fakes.ts';
import { generateCodeViewerTheme } from '#test-support/generators/code-viewer-theme.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { buildThemeFile } from '../domain/theme-file.ts';
import { createThemeFileStore } from '../infrastructure/theme-file-store.ts';
import { createUserFiles } from '../infrastructure/user-files.ts';
import { createTheme, deleteTheme, exportTheme, importTheme, listSavedThemes, resetTheme, saveTheme } from './manage-themes.ts';

function setUpThemes({
  answers = [],
  files = {},
  paths = [],
}: { answers?: boolean[]; files?: Record<string, string>; paths?: Array<string | null> } = {}) {
  const root = createTemporaryDirectory();
  const directory = path.join(root, 'user-data', 'code-viewer-themes');
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, `${name}.devaim-codeviewer-theme`), content);
  }
  return {
    directory,
    dependencies: {
      themeFiles: createThemeFileStore({ directory: () => directory }),
      settings: createTestSettings(root),
      confirmation: createScriptedConfirmation(answers),
      fileDialogs: createScriptedFileDialogs(paths),
      userFiles: createUserFiles(),
    },
    listFiles: () => (fs.existsSync(directory) ? fs.readdirSync(directory).sort() : []),
  };
}

function findBuiltIn(id: string): CodeViewerTheme {
  const theme = BUILT_IN_THEMES.find((builtIn) => builtIn.id === id);
  assert.ok(theme);
  return theme;
}

const NORD = findBuiltIn('nord');
const CHANGED_NORD = { ...NORD, palette: changePaletteColor(NORD.palette, 'keyword', '#ff0000') };

describe('the themes that the user changed or made', () => {
  it('are none at first, and make no folder', () => {
    const { dependencies, listFiles } = setUpThemes();

    assert.deepEqual([listSavedThemes(dependencies), listFiles()], [[], []]);
  });

  it('keep the change of a theme of devaim, under its name, until it is reset', () => {
    const { dependencies, listFiles } = setUpThemes();

    const saved = saveTheme(dependencies, { ...CHANGED_NORD, name: 'Not Nord' });
    const files = listFiles();
    const listed = listSavedThemes(dependencies);
    const reset = resetTheme(dependencies, 'nord');

    assert.deepEqual({ saved, files, listed }, { saved: [CHANGED_NORD], files: ['nord.devaim-codeviewer-theme'], listed: [CHANGED_NORD] });
    assert.deepEqual({ reset, files: listFiles() }, { reset: [], files: [] });
  });

  it('keep nothing of a theme of devaim that has its own colors again', () => {
    const { dependencies, listFiles } = setUpThemes();
    saveTheme(dependencies, CHANGED_NORD);

    const saved = saveTheme(dependencies, { ...NORD, palette: changePaletteColor(NORD.palette, 'background', 'rgb(46, 52, 64)') });

    assert.deepEqual([saved, listFiles()], [[], []]);
  });

  it('keep a new theme, which can then change, by name with the others', () => {
    const { dependencies, listFiles } = setUpThemes();
    const { id: _id, ...draft } = generateCodeViewerTheme({ name: ' My Midnight ' });
    saveTheme(dependencies, CHANGED_NORD);

    const { id, themes } = createTheme(dependencies, draft);
    const created = themes.find((theme) => theme.id === id);
    assert.ok(created);
    const changed = { ...created, palette: changePaletteColor(created.palette, 'comment', '#00ff00') };
    const saved = saveTheme(dependencies, changed);

    assert.deepEqual({ id, names: themes.map(({ name }) => name) }, { id: 'my-midnight', names: ['My Midnight', 'Nord'] });
    assert.deepEqual(
      { saved, files: listFiles() },
      { saved: [changed, CHANGED_NORD], files: ['my-midnight.devaim-codeviewer-theme', 'nord.devaim-codeviewer-theme'] },
    );
  });

  it('refuse a new theme without a name, or with the one of another theme', () => {
    const { dependencies, listFiles } = setUpThemes({
      files: { mine: buildThemeFile(generateCodeViewerTheme({ id: 'mine', name: 'Mine' })) },
    });
    const draft = generateCodeViewerTheme();

    const refusals = ['  ', 'tokyo  night ', 'MINE'].map((name) => {
      try {
        return createTheme(dependencies, { ...draft, name });
      } catch (error) {
        return error instanceof UserFacingError ? error.text.key : error;
      }
    });

    assert.deepEqual(refusals, ['errors.codeThemes.nameMissing', 'errors.codeThemes.nameTaken', 'errors.codeThemes.nameTaken']);
    assert.deepEqual(listFiles(), ['mine.devaim-codeviewer-theme']);
  });

  it('refuse a new theme with a wrong color', () => {
    const { dependencies, listFiles } = setUpThemes();
    const { palette } = NORD;

    assert.throws(() => createTheme(dependencies, { ...NORD, name: 'Mine', palette: changePaletteColor(palette, 'meta', 'blue') }), {
      text: text('errors.codeThemes.notAColor', { place: 'palette.tokens.meta' }),
    });
    assert.deepEqual(listFiles(), []);
  });

  it('take back a theme whose file is gone, and refuse to save one that is damaged', () => {
    const { dependencies, listFiles } = setUpThemes();

    const gone = generateCodeViewerTheme({ id: 'gone' });
    const saved = saveTheme(dependencies, gone);

    assert.throws(() => saveTheme(dependencies, { ...NORD, palette: changePaletteColor(NORD.palette, 'meta', 'blue') }), {
      text: text('errors.codeThemes.notAColor', { place: 'palette.tokens.meta' }),
    });
    assert.throws(() => resetTheme(dependencies, '../settings'), /no theme of devaim/);
    assert.deepEqual([saved, listFiles()], [[gone], ['gone.devaim-codeviewer-theme']]);
  });

  it('leave out the files that cannot be read, say why in the log, and never take their ids', (context: TestContext) => {
    const warn = context.mock.method(console, 'warn', () => undefined);
    const mine = generateCodeViewerTheme({ id: 'mine', name: 'Mine' });
    const { directory, dependencies } = setUpThemes({
      files: {
        mine: buildThemeFile(mine),
        broken: '{ "schemaVersion": 1',
        faded: buildThemeFile(mine).replace(mine.palette.background, 'grey'),
        'copy-of-mine': buildThemeFile(mine),
        'Broken-2': buildThemeFile(mine),
      },
    });
    fs.writeFileSync(path.join(directory, 'notes.txt'), 'Not a theme');

    const listed = listSavedThemes(dependencies);
    const { id } = createTheme(dependencies, { ...mine, name: 'Broken' });
    // The change says nothing again.
    const said = warn.mock.calls.map(({ arguments: [message] }) => String(message));

    assert.deepEqual({ listed, count: said.length, id }, { listed: [mine], count: 4, id: 'broken-3' });
    // No text of the user, such as the name of a theme, which is that of its file too.
    assert.deepEqual(said.sort(), [
      'A theme of the code is left out: The name of the file is not words in small letters joined with "-".',
      'A theme of the code is left out: errors.codeThemes.notAColor palette.background',
      'A theme of the code is left out: errors.codeThemes.notATheme',
      'A theme of the code is left out: id is not the name of the file.',
    ]);
  });

  it('say why a file cannot be read without its path, which has the name that the user gave', (context: TestContext) => {
    const warn = context.mock.method(console, 'warn', () => undefined);
    const { directory, dependencies } = setUpThemes();
    fs.mkdirSync(path.join(directory, 'my-secret.devaim-codeviewer-theme'), { recursive: true });

    assert.deepEqual(listSavedThemes(dependencies), []);
    assert.deepEqual(
      warn.mock.calls.map(({ arguments: [message] }) => message),
      ['A theme of the code is left out: EISDIR'],
    );
  });

  it('keep the name and the id of a theme of devaim from a file written by hand, and from a new theme', () => {
    const { dependencies } = setUpThemes({ files: { nord: buildThemeFile({ ...CHANGED_NORD, name: 'My Nord' }) } });

    const { id } = createTheme(dependencies, { ...CHANGED_NORD, name: 'Dracula!' });

    assert.deepEqual([listSavedThemes(dependencies).find((theme) => theme.id === 'nord')?.name, id], ['Nord', 'dracula-2']);
  });

  it('are none when their folder cannot be listed', (context: TestContext) => {
    const warn = context.mock.method(console, 'warn', () => undefined);
    const { directory, dependencies } = setUpThemes();
    fs.mkdirSync(path.dirname(directory), { recursive: true });
    fs.writeFileSync(directory, 'A file in the place of the folder');

    assert.deepEqual([listSavedThemes(dependencies), warn.mock.callCount()], [[], 1]);
  });

  it('are not made when their folder cannot be listed: a file could be there under the same name', () => {
    const { dependencies } = setUpThemes();
    const themeFiles = {
      ...dependencies.themeFiles,
      listIds: () => {
        throw new Error('EACCES');
      },
      write: () => assert.fail('It wrote a file.'),
    };

    assert.throws(() => createTheme({ themeFiles }, generateCodeViewerTheme()), /EACCES/);
  });

  it('lose a theme of the user once they confirm, and the code goes back to Auto when it used it', async () => {
    const { dependencies, listFiles } = setUpThemes({
      answers: [false, true],
      files: { mine: buildThemeFile(generateCodeViewerTheme({ id: 'mine', name: 'Mine' })) },
    });
    dependencies.settings.update({ codeViewerThemeId: 'mine' });

    const refused = await deleteTheme(dependencies, 'mine');
    const whenRefused = { files: listFiles(), chosen: dependencies.settings.fetch().codeViewerThemeId };
    const deleted = await deleteTheme(dependencies, 'mine');

    assert.deepEqual(dependencies.confirmation.requests[0], {
      message: text('settings.codeThemes.deleteConfirm', { name: 'Mine' }),
      details: [text('settings.codeThemes.deleteDetails')],
      confirmLabel: text('settings.codeThemes.delete'),
    });
    assert.deepEqual({ refused, whenRefused }, { refused: null, whenRefused: { files: ['mine.devaim-codeviewer-theme'], chosen: 'mine' } });
    assert.deepEqual(
      { deleted, files: listFiles(), chosen: dependencies.settings.fetch().codeViewerThemeId },
      { deleted: [], files: [], chosen: 'auto' },
    );
  });

  it('lose a theme that the code does not use without a change of the settings, and never one of devaim', async () => {
    const { dependencies } = setUpThemes({
      answers: [true, true],
      files: { mine: buildThemeFile(generateCodeViewerTheme({ id: 'mine' })) },
    });
    dependencies.settings.update({ codeViewerThemeId: 'nord' });
    saveTheme(dependencies, CHANGED_NORD);

    await deleteTheme(dependencies, 'mine');

    await assert.rejects(deleteTheme(dependencies, 'nord'), /no theme of the user/);
    assert.deepEqual([dependencies.settings.fetch().codeViewerThemeId, listSavedThemes(dependencies)], ['nord', [CHANGED_NORD]]);
  });
});

// A file of the user, outside devaim.
function writeUserFile(content: string, name = 'shared.devaim-codeviewer-theme'): string {
  const filePath = path.join(createTemporaryDirectory(), name);
  fs.writeFileSync(filePath, content);
  return filePath;
}

describe('a theme that the user imports', () => {
  it('is added as it is when nothing has its name nor its id', async () => {
    const shared = generateCodeViewerTheme({ id: 'my-midnight', name: 'My Midnight' });
    const { dependencies, listFiles } = setUpThemes({ paths: [writeUserFile(buildThemeFile(shared))] });

    const added = await importTheme(dependencies);

    assert.deepEqual(added, { id: 'my-midnight', name: 'My Midnight', themes: [shared] });
    assert.deepEqual(listFiles(), ['my-midnight.devaim-codeviewer-theme']);
    assert.deepEqual(dependencies.fileDialogs.requests, [
      {
        title: text('settings.codeThemes.importTitle'),
        type: { name: text('settings.codeThemes.fileType'), extension: 'devaim-codeviewer-theme' },
      },
    ]);
  });

  itParam(
    'takes the place of no other: ${value.id} "${value.name}" becomes ${value.free.id} "${value.free.name}"',
    [
      { id: 'nord', name: 'Nord', free: { id: 'nord-2', name: 'Nord 2' } },
      { id: 'nord', name: 'My Nord', free: { id: 'my-nord', name: 'My Nord' } },
      { id: 'other', name: 'NORD', free: { id: 'other', name: 'NORD 2' } },
      { id: 'mine', name: 'Mine', free: { id: 'mine-2', name: 'Mine 2' } },
      { id: 'broken', name: 'Broken', free: { id: 'broken-2', name: 'Broken' } },
    ],
    async ({ id, name, free }) => {
      const mine = generateCodeViewerTheme({ id: 'mine', name: 'Mine' });
      const { dependencies, directory } = setUpThemes({
        files: { mine: buildThemeFile(mine), broken: '{' },
        paths: [writeUserFile(buildThemeFile({ ...CHANGED_NORD, id, name }))],
      });

      const added = await importTheme(dependencies);

      assert.deepEqual({ id: added?.id, name: added?.name }, free);
      assert.deepEqual(
        added?.themes.find((theme) => theme.id === free.id),
        { ...CHANGED_NORD, ...free },
      );
      assert.deepEqual(
        [
          added?.themes.find((theme) => theme.id === 'mine'),
          fs.readFileSync(path.join(directory, 'broken.devaim-codeviewer-theme'), 'utf8'),
        ],
        [mine, '{'],
      );
    },
  );

  it('can come twice from the same file', async () => {
    const file = writeUserFile(buildThemeFile(NORD));
    const { dependencies } = setUpThemes({ paths: [file, file] });

    const names = [await importTheme(dependencies), await importTheme(dependencies)].map((added) => added?.name);

    assert.deepEqual(names, ['Nord 2', 'Nord 3']);
  });

  it('changes nothing when the user chooses no file', async () => {
    const { dependencies, listFiles } = setUpThemes({ paths: [null] });

    assert.deepEqual([await importTheme(dependencies), listFiles()], [null, []]);
  });

  it('is refused with what is wrong in its file', async () => {
    const { dependencies, listFiles } = setUpThemes({ paths: [writeUserFile(buildThemeFile(NORD).replace('#2e3440', 'grey'))] });

    await assert.rejects(importTheme(dependencies), { text: text('errors.codeThemes.notAColor', { place: 'palette.background' }) });
    assert.deepEqual(listFiles(), []);
  });

  it('takes the place of no theme that the user made while the dialog was open', async () => {
    const mine = generateCodeViewerTheme({ id: 'my-midnight', name: 'My Midnight' });
    const { dependencies } = setUpThemes();
    const chooseFile = () => {
      createTheme(dependencies, mine);
      return Promise.resolve(writeUserFile(buildThemeFile({ ...CHANGED_NORD, id: 'my-midnight', name: 'My Midnight' })));
    };

    const added = await importTheme({ ...dependencies, fileDialogs: { ...dependencies.fileDialogs, chooseFile } });

    assert.deepEqual(added?.themes, [mine, { ...CHANGED_NORD, id: 'my-midnight-2', name: 'My Midnight 2' }]);
  });
});

describe('a theme that the user exports', () => {
  it('goes to the file that they choose, which another devaim can import', async () => {
    const filePath = path.join(createTemporaryDirectory(), 'my nord.devaim-codeviewer-theme');
    const { dependencies } = setUpThemes({ paths: [filePath, filePath] });

    const written = await exportTheme(dependencies, { ...CHANGED_NORD, name: 'Not Nord' });
    const added = await importTheme(dependencies);

    assert.equal(written, filePath);
    assert.deepEqual(JSON.parse(fs.readFileSync(filePath, 'utf8')), { schemaVersion: 1, ...CHANGED_NORD });
    assert.deepEqual(added?.themes, [{ ...CHANGED_NORD, id: 'nord-2', name: 'Nord 2' }]);
    assert.deepEqual(dependencies.fileDialogs.requests[0], {
      title: text('settings.codeThemes.exportTitle', { name: 'Nord' }),
      fileName: 'nord.devaim-codeviewer-theme',
      type: { name: text('settings.codeThemes.fileType'), extension: 'devaim-codeviewer-theme' },
    });
  });

  it('writes nothing when the user chooses no file, nor when it is damaged', async () => {
    const folder = createTemporaryDirectory();
    const { dependencies } = setUpThemes({ paths: [null, path.join(folder, 'two')] });

    const none = await exportTheme(dependencies, NORD);

    await assert.rejects(exportTheme(dependencies, { ...NORD, name: '' }));
    assert.deepEqual([none, fs.readdirSync(folder)], [null, []]);
  });
});
