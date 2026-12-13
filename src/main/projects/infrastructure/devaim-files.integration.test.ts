import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { DevaimFileChange } from '../../../shared/contract/projects.ts';
import { createDevaimFileStore, createDevaimFileWatcher } from './devaim-files.ts';

function setUpWatchedProject(initialFiles: Record<string, string>) {
  const project = generateProject({ worktreePath: createTemporaryDirectory() });
  const devaimDirectory = path.join(project.worktreePath, '.devaim');
  fs.mkdirSync(devaimDirectory, { recursive: true });
  for (const [fileName, content] of Object.entries(initialFiles)) {
    fs.mkdirSync(path.dirname(path.join(devaimDirectory, fileName)), { recursive: true });
    fs.writeFileSync(path.join(devaimDirectory, fileName), content);
  }
  const changes: Array<{ change: DevaimFileChange; previousContent: string | null }> = [];
  let resolveNextChange = () => {};
  const watcher = createDevaimFileWatcher(createDevaimFileStore(), (change, { previousContent }) => {
    changes.push({ change, previousContent });
    resolveNextChange();
  });
  watcher.watch(project);
  return {
    changes,
    devaimDirectory,
    waitForChange: () => new Promise<void>((resolve) => (resolveNextChange = resolve)),
    stop: () => watcher.unwatchAll(),
  };
}

describe('createDevaimFileWatcher', () => {
  it('passes the content read when the watch started as the previous content', async () => {
    const { changes, devaimDirectory, waitForChange, stop } = setUpWatchedProject({ 'investigation-status.json': '{"status":"done"}' });
    const nextChange = waitForChange();

    fs.writeFileSync(path.join(devaimDirectory, 'investigation-status.json'), '{"status":"done","confidence":90}');
    await nextChange;
    stop();

    assert.deepEqual(
      changes.map(({ change, previousContent }) => ({ fileName: change.fileName, previousContent })),
      [{ fileName: 'investigation-status.json', previousContent: '{"status":"done"}' }],
    );
  });

  it('reports a deleted review that was created before the watch started', async () => {
    const { changes, devaimDirectory, waitForChange, stop } = setUpWatchedProject({ 'reviews/security.md': '# Security' });
    const nextChange = waitForChange();

    fs.rmSync(path.join(devaimDirectory, 'reviews', 'security.md'));
    await nextChange;
    stop();

    assert.deepEqual(
      changes.map(({ change }) => ({ fileName: change.fileName, content: change.content })),
      [{ fileName: 'reviews/security.md', content: null }],
    );
  });
});
