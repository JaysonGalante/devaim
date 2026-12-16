import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createScriptedConfirmation } from '#test-support/fakes.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createMemoryFileStore } from '../infrastructure/memory-file-store.ts';
import { createMemory, deleteMemory, importMemoriesIntoStore, listMemories, readMemory, writeMemory } from './manage-memories.ts';

function setUpMemories(confirmationAnswers: boolean[] = []) {
  const root = createTemporaryDirectory();
  const memoriesDirectory = path.join(root, 'user-data', 'memories');
  const memoryFiles = createMemoryFileStore({ directory: () => memoriesDirectory });
  return {
    root,
    memoriesDirectory,
    memoryFiles,
    dependencies: {
      memoryFiles,
      confirmation: createScriptedConfirmation(confirmationAnswers),
    },
  };
}

describe('devaim-owned memories CRUD', () => {
  it('creates, lists, reads, edits, and deletes memories in devaim storage without touching ~/.claude', async () => {
    const { root, memoriesDirectory, dependencies } = setUpMemories([true]);

    const fileName = createMemory(dependencies, {
      name: 'release-checklist',
      type: 'project',
      description: 'Run tests before tagging',
      body: 'Always run npm test first.',
    });

    assert.equal(fileName, 'release-checklist.md');
    assert.equal(fs.existsSync(path.join(root, '.claude')), false);
    assert.equal(fs.existsSync(path.join(memoriesDirectory, 'release-checklist.md')), true);
    assert.match(fs.readFileSync(path.join(memoriesDirectory, 'MEMORY.md'), 'utf8'), /release-checklist\.md/);

    const listed = listMemories(dependencies);
    assert.equal(listed.directory, memoriesDirectory);
    assert.equal(listed.memories.length, 1);
    assert.equal(listed.memories[0]?.description, 'Run tests before tagging');

    const updated = `${readMemory(dependencies, fileName)}\nExtra note.\n`;
    writeMemory(dependencies, fileName, updated);
    assert.equal(readMemory(dependencies, fileName), updated);

    const deleted = await deleteMemory(dependencies, fileName);
    assert.equal(deleted, true);
    assert.equal(listMemories(dependencies).memories.length, 0);
    assert.doesNotMatch(fs.readFileSync(path.join(memoriesDirectory, 'MEMORY.md'), 'utf8'), /release-checklist\.md/);
  });

  it('imports external memory files without overwriting existing devaim memories', () => {
    const { memoryFiles, dependencies } = setUpMemories();
    createMemory(dependencies, { name: 'shared-rule', type: 'feedback', description: 'Devaim version', body: 'Keep this.' });

    const outcome = importMemoriesIntoStore(memoryFiles, [
      { fileName: 'shared-rule.md', content: '---\nname: shared-rule\ndescription: Old\ntype: feedback\n---\nOld' },
      {
        fileName: 'feedback_testing.md',
        content: '---\nname: feedback_testing\ndescription: Test integration flows\ntype: feedback\n---\nDetails',
      },
    ]);

    assert.deepEqual(outcome, { importedCount: 1, skippedCount: 1 });
    assert.match(readMemory(dependencies, 'shared-rule.md'), /Keep this\./);
    assert.match(readMemory(dependencies, 'feedback_testing.md'), /Details/);
    assert.match(memoryFiles.read('MEMORY.md') ?? '', /feedback_testing\.md/);
  });
});
