import fs from 'node:fs';
import path from 'node:path';
import type { BrowserWindow, Dialog } from 'electron';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type TranslatableText, text } from '#shared/i18n/text.ts';
import type { Confirmation } from './confirmation-dialog.ts';

// The files that a dialog shows, such as the themes. The extension has no dot.
export interface FileType {
  name: TranslatableText;
  extension: string;
}

// The dialogs of the system for the files of the user. Each gives a path, or null when the user chooses none.
export interface FileDialogs {
  chooseFile(request: { title: TranslatableText; type: FileType }): Promise<string | null>;
  // The path has the extension of the type. When a file is there, the user agreed to replace it.
  chooseDestination(request: { title: TranslatableText; fileName: string; type: FileType }): Promise<string | null>;
}

export function createFileDialogs({
  dialog,
  window,
  confirmation,
  platform,
  fetchLanguage,
}: {
  dialog: Pick<Dialog, 'showOpenDialog' | 'showSaveDialog'>;
  window: BrowserWindow;
  confirmation: Confirmation;
  platform: NodeJS.Platform;
  fetchLanguage: () => Language;
}): FileDialogs {
  // The dialog of the system asks before it gives a file that is there. But some dialogs of Linux do not (electron/electron#56118), and
  // none knows the extension that devaim adds.
  const canWrite = async (filePath: string, chosenPath: string) => {
    if ((platform !== 'linux' && filePath === chosenPath) || !isThere(filePath)) return true;
    return confirmation.confirm({
      message: text('common.replaceFile', { file: path.basename(filePath) }),
      details: [text('common.replaceFileDetails')],
      confirmLabel: text('common.replace'),
    });
  };
  return {
    async chooseFile({ title, type }) {
      const renderText = createTextRenderer(fetchLanguage());
      const { canceled, filePaths } = await dialog.showOpenDialog(window, {
        title: renderText(title),
        properties: ['openFile'],
        // A file can come under another name, such as from a message.
        filters: [
          { name: renderText(type.name), extensions: [type.extension] },
          { name: renderText(text('common.allFiles')), extensions: ['*'] },
        ],
      });
      return canceled ? null : (filePaths[0] ?? null);
    },
    async chooseDestination({ title, fileName, type }) {
      const renderText = createTextRenderer(fetchLanguage());
      const { canceled, filePath: chosenPath } = await dialog.showSaveDialog(window, {
        title: renderText(title),
        defaultPath: fileName,
        filters: [{ name: renderText(type.name), extensions: [type.extension] }],
      });
      if (canceled || chosenPath === '') return null;
      const end = `.${type.extension}`;
      const filePath = chosenPath.endsWith(end) ? chosenPath : `${chosenPath}${end}`;
      return (await canWrite(filePath, chosenPath)) ? filePath : null;
    },
  };
}

// A link to a file that is gone is there too. A folder that devaim cannot open says nothing: the write then says why it fails.
function isThere(filePath: string): boolean {
  try {
    return fs.lstatSync(filePath, { throwIfNoEntry: false }) !== undefined;
  } catch {
    return false;
  }
}
