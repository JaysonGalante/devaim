import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { DevaimFileChange } from '#shared/contract';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createDevaimFileWatcher } from './devaim-file-watcher.ts';
import { createDevaimFileStore } from './devaim-files.ts';

const FILE_EVENTS_SETTLE_MS = 300;
// Less than how long the watcher waits for a file to be quiet.
const QUICK_WRITE_MS = 10;
const TEST_TIMEOUT_MS = 10 * 1000;
const CHANGES_TIMEOUT_MS = 5 * 1000;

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
  const imageChanges: string[] = [];
  const watcher = createDevaimFileWatcher(
    createDevaimFileStore(),
    (change, { previousContent }) => {
      changes.push({ change, previousContent });
      resolveNextChange();
    },
    (projectId) => imageChanges.push(projectId),
  );
  watcher.watch(project);
  after(() => watcher.unwatchAll());
  await setTimeout(FILE_EVENTS_SETTLE_MS);
  return {
    changes,
    imageChanges,
    devaimDirectory,
    project,
    watcher,
    waitForChange: () => new Promise<void>((resolve) => (resolveNextChange = resolve)),
    // Gives up after a while: the assertion that follows then says which change is missing.
    waitForChanges: async (count: number) => {
      const deadline = Date.now() + CHANGES_TIMEOUT_MS;
      while (changes.length < count && Date.now() < deadline) await setTimeout(QUICK_WRITE_MS);
    },
    stop: () => watcher.unwatchAll(),
  };
}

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

  it('reports several quick writes of a file once, with what it holds in the end', { timeout: TEST_TIMEOUT_MS }, async () => {
    const { changes, devaimDirectory, waitForChanges, stop } = await setUpWatchedProject({ 'decisions.md': 'first' });

    for (const content of ['second', 'third', 'fourth']) {
      fs.writeFileSync(path.join(devaimDirectory, 'decisions.md'), content);
      await setTimeout(QUICK_WRITE_MS);
    }
    await waitForChanges(1);
    await setTimeout(FILE_EVENTS_SETTLE_MS);
    stop();

    assert.deepEqual(
      changes.map(({ change, previousContent }) => ({ content: change.content, previousContent })),
      [{ content: 'fourth', previousContent: 'first' }],
    );
  });

  it('reports a file that goes back to what it held at first', { timeout: TEST_TIMEOUT_MS }, async () => {
    const { changes, devaimDirectory, waitForChanges, stop } = await setUpWatchedProject({ 'decisions.md': 'first' });

    fs.writeFileSync(path.join(devaimDirectory, 'decisions.md'), 'second');
    await waitForChanges(1);
    fs.writeFileSync(path.join(devaimDirectory, 'decisions.md'), 'first');
    await waitForChanges(2);
    stop();

    assert.deepEqual(
      changes.map(({ change, previousContent }) => ({ content: change.content, previousContent })),
      [
        { content: 'second', previousContent: 'first' },
        { content: 'first', previousContent: 'second' },
      ],
    );
  });

  it('reports each of two files that change at once', { timeout: TEST_TIMEOUT_MS }, async () => {
    const { changes, devaimDirectory, waitForChanges, stop } = await setUpWatchedProject({ 'decisions.md': 'first', 'issue.md': 'first' });

    for (const fileName of ['decisions.md', 'issue.md']) fs.writeFileSync(path.join(devaimDirectory, fileName), 'second');
    await waitForChanges(2);
    stop();

    assert.deepEqual(changes.map(({ change }) => change.fileName).sort(), ['decisions.md', 'issue.md']);
  });

  it('says nothing of a file written again as it was, nor of a file that devaim does not watch', { timeout: TEST_TIMEOUT_MS }, async () => {
    const { changes, devaimDirectory, stop } = await setUpWatchedProject({ 'decisions.md': 'first' });

    fs.writeFileSync(path.join(devaimDirectory, 'decisions.md'), 'first');
    fs.writeFileSync(path.join(devaimDirectory, 'notes.md'), 'mine');
    await setTimeout(FILE_EVENTS_SETTLE_MS);
    stop();

    assert.deepEqual(changes, []);
  });

  it('tells once that Confluence images changed, whatever their number, and again later', { timeout: TEST_TIMEOUT_MS }, async () => {
    const { changes, imageChanges, devaimDirectory, project, stop } = await setUpWatchedProject({
      'confluence/media/101/flow.png': 'first',
      'confluence/media/101/notes/deep.png': 'first',
    });
    const writeImage = (relativePath: string, content: string) => {
      const filePath = path.join(devaimDirectory, 'confluence', 'media', relativePath);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, content);
    };

    for (const image of ['101/flow.png', '101/new.png', '102/first.png']) writeImage(image, 'second');
    await setTimeout(2 * FILE_EVENTS_SETTLE_MS);
    const together = [...imageChanges];
    writeImage('101/notes/deep.png', 'second');
    await setTimeout(2 * FILE_EVENTS_SETTLE_MS);
    const elsewhere = imageChanges.length;
    writeImage('102/first.png', 'third');
    await setTimeout(2 * FILE_EVENTS_SETTLE_MS);
    stop();

    assert.deepEqual(
      { together, elsewhere, later: imageChanges.length, changes },
      { together: [project.id], elsewhere: 1, later: 2, changes: [] },
    );
  });

  it('watches a project once, and no more once told to stop', { timeout: TEST_TIMEOUT_MS }, async () => {
    const { changes, devaimDirectory, project, waitForChanges, watcher } = await setUpWatchedProject({ 'decisions.md': 'first' });
    watcher.watch(project);
    fs.writeFileSync(path.join(devaimDirectory, 'decisions.md'), 'second');
    await waitForChanges(1);
    await setTimeout(FILE_EVENTS_SETTLE_MS);

    watcher.unwatch(project.id);
    fs.writeFileSync(path.join(devaimDirectory, 'decisions.md'), 'third');
    await setTimeout(FILE_EVENTS_SETTLE_MS);

    assert.deepEqual(
      changes.map(({ change }) => change.content),
      ['second'],
    );
  });
});
