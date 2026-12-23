import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { DevaimFileChange } from '#shared/contract';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createDevaimFileStore, createDevaimFileWatcher } from './devaim-files.ts';

const FILE_EVENTS_SETTLE_MS = 300;
const TEST_TIMEOUT_MS = 10 * 1000;

async function setUpWatchedProject(initialFiles: Record<string, string>) {
  const project = generateProject({ worktreePath: createTemporaryDirectory() });
  const devaimDirectory = path.join(project.worktreePath, '.devaim');
  fs.mkdirSync(devaimDirectory, { recursive: true });
  for (const [fileName, content] of Object.entries(initialFiles)) {
    fs.mkdirSync(path.dirname(path.join(devaimDirectory, fileName)), { recursive: true });
    fs.writeFileSync(path.join(devaimDirectory, fileName), content);
  }
  await setTimeout(FILE_EVENTS_SETTLE_MS);
  const changes: Array<{ change: DevaimFileChange; previousContent: string | null }> = [];
  let resolveNextChange = () => {};
  const watcher = createDevaimFileWatcher(createDevaimFileStore(), (change, { previousContent }) => {
    changes.push({ change, previousContent });
    resolveNextChange();
  });
  watcher.watch(project);
  after(() => watcher.unwatchAll());
  await setTimeout(FILE_EVENTS_SETTLE_MS);
  return {
    changes,
    devaimDirectory,
    waitForChange: () => new Promise<void>((resolve) => (resolveNextChange = resolve)),
    stop: () => watcher.unwatchAll(),
  };
}

describe('createDevaimFileStore', () => {
  it('writes an image over the one of the same name, but never out of the .devaim folder', () => {
    const project = generateProject({ worktreePath: createTemporaryDirectory() });
    const store = createDevaimFileStore();
    for (const content of ['old', 'new']) store.writeBinary(project, 'issue-media/a.png', Buffer.from(content));

    const act = () => store.writeBinary(project, '../a.png', Buffer.from('new'));

    assert.throws(act, /Refusing to write outside \.devaim/);
    assert.equal(store.read(project, 'issue-media/a.png'), 'new');
    assert.equal(fs.existsSync(path.join(project.worktreePath, 'a.png')), false);
  });
});

describe('createDevaimFileWatcher', () => {
  it('passes the content read when the watch started as the previous content', { timeout: TEST_TIMEOUT_MS }, async () => {
    const { changes, devaimDirectory, waitForChange, stop } = await setUpWatchedProject({
      'investigation-status.json': '{"status":"done"}',
    });
    const nextChange = waitForChange();

    fs.writeFileSync(path.join(devaimDirectory, 'investigation-status.json'), '{"status":"done","confidence":90}');
    await nextChange;
    stop();

    assert.deepEqual(
      changes.map(({ change, previousContent }) => ({ fileName: change.fileName, previousContent })),
      [{ fileName: 'investigation-status.json', previousContent: '{"status":"done"}' }],
    );
  });

  it('reports a deleted review that was created before the watch started', { timeout: TEST_TIMEOUT_MS }, async () => {
    const { changes, devaimDirectory, waitForChange, stop } = await setUpWatchedProject({ 'reviews/security.md': '# Security' });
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
