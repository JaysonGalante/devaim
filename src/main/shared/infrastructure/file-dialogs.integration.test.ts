import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { BrowserWindow, OpenDialogOptions, SaveDialogOptions } from 'electron';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { createScriptedConfirmation } from '#test-support/fakes.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { type FileType, createFileDialogs } from './file-dialogs.ts';

const WINDOW = { id: 1 } as BrowserWindow;
const THEMES: FileType = { name: text('settings.codeThemes.fileType'), extension: 'theme' };
const IMPORT = { title: text('settings.codeThemes.importTitle'), type: THEMES };
const EXPORT = { title: text('settings.codeThemes.exportTitle', { name: 'Nord' }), fileName: 'nord.theme', type: THEMES };

// The dialogs of the system, whose user chooses the path given, or closes them.
function setUpDialogs({
  chosenPath = '',
  platform = 'darwin',
  answers = [],
}: { chosenPath?: string; platform?: NodeJS.Platform; answers?: boolean[] } = {}) {
  const shown: Array<OpenDialogOptions | SaveDialogOptions> = [];
  const windows: unknown[] = [];
  const confirmation = createScriptedConfirmation(answers);
  let language: Language = 'en';
  const note = (window: unknown, options: unknown) => {
    windows.push(window);
    shown.push(options as OpenDialogOptions);
  };
  const dialog = {
    showOpenDialog: (window: unknown, options: unknown) => {
      note(window, options);
      return Promise.resolve({ canceled: chosenPath === '', filePaths: chosenPath === '' ? [] : [chosenPath] });
    },
    showSaveDialog: (window: unknown, options: unknown) => {
      note(window, options);
      return Promise.resolve({ canceled: chosenPath === '', filePath: chosenPath });
    },
  } as unknown as Parameters<typeof createFileDialogs>[0]['dialog'];
  return {
    shown,
    windows,
    confirmation,
    speak: (next: Language) => {
      language = next;
    },
    dialogs: createFileDialogs({ dialog, window: WINDOW, confirmation, platform, fetchLanguage: () => language }),
  };
}

describe('the dialog that chooses a file', () => {
  it('shows one file of the type at most, or any file, over the window, in the language of the app', async () => {
    const { dialogs, shown, windows, speak } = setUpDialogs({ chosenPath: '/home/me/nord.theme' });

    const filePath = await dialogs.chooseFile(IMPORT);
    speak('fr');
    await dialogs.chooseFile(IMPORT);

    assert.deepEqual([filePath, windows], ['/home/me/nord.theme', [WINDOW, WINDOW]]);
    assert.deepEqual(shown, [
      {
        title: 'Import a theme of the code',
        properties: ['openFile'],
        filters: [
          { name: 'Themes of the code', extensions: ['theme'] },
          { name: 'All files', extensions: ['*'] },
        ],
      },
      {
        title: 'Importer un thème du code',
        properties: ['openFile'],
        filters: [
          { name: 'Thèmes du code', extensions: ['theme'] },
          { name: 'Tous les fichiers', extensions: ['*'] },
        ],
      },
    ]);
  });

  it('gives nothing when the user closes it', async () => {
    const { dialogs } = setUpDialogs();

    assert.deepEqual([await dialogs.chooseFile(IMPORT), await dialogs.chooseDestination(EXPORT)], [null, null]);
  });
});

describe('the dialog that chooses where to write', () => {
  it('proposes the name of the file, and the type', async () => {
    const { dialogs, shown } = setUpDialogs({ chosenPath: '/home/me/nord.theme' });

    const filePath = await dialogs.chooseDestination(EXPORT);

    assert.equal(filePath, '/home/me/nord.theme');
    assert.deepEqual(shown, [
      { title: 'Export the theme Nord', defaultPath: 'nord.theme', filters: [{ name: 'Themes of the code', extensions: ['theme'] }] },
    ]);
  });

  itParam(
    'gives ${value.given} for ${value.chosen}',
    [
      { chosen: 'nord.theme', given: 'nord.theme' },
      { chosen: 'nord', given: 'nord.theme' },
      { chosen: 'nord.json', given: 'nord.json.theme' },
      { chosen: 'my.theme.old', given: 'my.theme.old.theme' },
    ],
    async ({ chosen, given }) => {
      const folder = createTemporaryDirectory();
      const { dialogs, confirmation } = setUpDialogs({ chosenPath: path.join(folder, chosen), platform: 'linux' });

      const filePath = await dialogs.chooseDestination(EXPORT);

      assert.deepEqual([filePath, confirmation.requests], [path.join(folder, given), []]);
    },
  );

  itParam(
    'asks before it gives a file that is there, when the system may not have asked: ${value.platform}, ${value.chosen}',
    [
      { platform: 'linux' as const, chosen: 'nord.theme', asks: true },
      { platform: 'linux' as const, chosen: 'nord', asks: true },
      { platform: 'darwin' as const, chosen: 'nord', asks: true },
      { platform: 'darwin' as const, chosen: 'nord.theme', asks: false },
    ],
    async ({ platform, chosen, asks }) => {
      const folder = createTemporaryDirectory();
      fs.writeFileSync(path.join(folder, 'nord.theme'), 'Mine');
      const { dialogs, confirmation } = setUpDialogs({ chosenPath: path.join(folder, chosen), platform, answers: [false, true] });

      const paths = [await dialogs.chooseDestination(EXPORT), await dialogs.chooseDestination(EXPORT)];

      const filePath = path.join(folder, 'nord.theme');
      const request = {
        message: text('common.replaceFile', { file: 'nord.theme' }),
        details: [text('common.replaceFileDetails')],
        confirmLabel: text('common.replace'),
      };
      assert.deepEqual(
        { paths, requests: confirmation.requests },
        asks ? { paths: [null, filePath], requests: [request, request] } : { paths: [filePath, filePath], requests: [] },
      );
    },
  );

  it('asks before it gives a link, also when its file is gone', async () => {
    const link = path.join(createTemporaryDirectory(), 'nord.theme');
    fs.symlinkSync('gone', link);
    const { dialogs, confirmation } = setUpDialogs({ chosenPath: link, platform: 'linux', answers: [false] });

    assert.deepEqual([await dialogs.chooseDestination(EXPORT), confirmation.requests.length], [null, 1]);
  });

  it('gives a path in a folder that it cannot open, for the write to say why it fails', async () => {
    const folder = createTemporaryDirectory();
    const filePath = path.join(folder, 'nord.theme');
    fs.chmodSync(folder, 0o000);
    const { dialogs } = setUpDialogs({ chosenPath: filePath, platform: 'linux' });

    const given = await dialogs.chooseDestination(EXPORT).finally(() => {
      fs.chmodSync(folder, 0o700);
    });

    assert.equal(given, filePath);
  });
});
