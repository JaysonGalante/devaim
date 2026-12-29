import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { MessageFile } from '#main/conversations/domain/agent-message.ts';
import { UserFacingError } from '#shared/errors.ts';
import { MAX_MESSAGE_FILES_BYTES } from '#shared/message-files.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { checkMessageFiles } from './opencode-message-files.ts';

const HALF = MAX_MESSAGE_FILES_BYTES / 2;

describe('checkMessageFiles', () => {
  itParam(
    'takes ${value.title}',
    [
      { title: 'no file', files: [] },
      { title: 'files that fit together', files: [{ kind: 'project-file', path: 'half.txt' }, buildUpload(HALF)] },
      { title: 'a folder, whatever is in it', files: [{ kind: 'project-file', path: 'large/' }] },
      { title: 'a link that stays in the project', files: [{ kind: 'project-file', path: 'inside.txt' }] },
      { title: 'a file whose name starts with two dots', files: [{ kind: 'project-file', path: '..env' }] },
    ] satisfies { title: string; files: MessageFile[] }[],
    async ({ files }) => {
      const directory = createProject();

      await assert.doesNotReject(() => checkMessageFiles(files, directory));
    },
  );

  itParam(
    'refuses ${value.title}',
    [
      { title: 'files of the computer that are too large together', files: [buildUpload(HALF), buildUpload(HALF + 1)] },
      {
        title: 'a file of the project that is too large with another',
        files: [{ kind: 'project-file', path: 'half.txt' }, buildUpload(HALF + 1)],
      },
      { title: 'a file of the project that is too large alone', files: [{ kind: 'project-file', path: 'large/all.txt' }] },
    ] satisfies { title: string; files: MessageFile[] }[],
    async ({ files }) => {
      const directory = createProject();

      await assert.rejects(() => checkMessageFiles(files, directory), new UserFacingError('errors.agents.filesTooLarge'));
    },
  );

  itParam(
    'refuses ${value}, which is not in the project',
    ['../secret.txt', '..', 'large/../../secret.txt', 'secret-link.txt', 'folder-link/secret.txt'],
    async (filePath) => {
      const directory = createProject();

      const act = () => checkMessageFiles([{ kind: 'project-file', path: filePath }], directory);

      await assert.rejects(act, { message: `${filePath} is not in the project.` });
    },
  );

  it('names a file that is gone', async () => {
    const act = () => checkMessageFiles([{ kind: 'project-file', path: 'src/gone file.ts' }], createProject());

    await assert.rejects(act, new UserFacingError('errors.agents.fileUnreadable', { file: 'gone file.ts' }));
  });
});

// A project beside a file that is not its own, with links in and out of it.
function createProject(): string {
  const root = createTemporaryDirectory();
  const directory = path.join(root, 'project');
  fs.mkdirSync(path.join(directory, 'large'), { recursive: true });
  fs.writeFileSync(path.join(root, 'secret.txt'), 'secret');
  fs.writeFileSync(path.join(directory, '..env'), '');
  fs.writeFileSync(path.join(directory, 'half.txt'), Buffer.alloc(HALF, 'a'));
  fs.writeFileSync(path.join(directory, 'large', 'all.txt'), Buffer.alloc(MAX_MESSAGE_FILES_BYTES + 1, 'a'));
  fs.symlinkSync('half.txt', path.join(directory, 'inside.txt'));
  fs.symlinkSync('../secret.txt', path.join(directory, 'secret-link.txt'));
  fs.symlinkSync('..', path.join(directory, 'folder-link'));
  return directory;
}

function buildUpload(size: number): MessageFile {
  return { kind: 'upload', name: 'notes.txt', mimeType: 'text/plain', content: Buffer.alloc(size, 'a').toString('base64') };
}
