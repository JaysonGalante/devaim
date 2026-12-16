import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createClaudeCodeSource } from '#main/migration/infrastructure/claude-code-source.ts';
import { createTestSettings } from '#test-support/fakes.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { buildClaudeMemoryDirectory } from '../domain/memory.ts';
import { createMemoryFileStore } from '../infrastructure/memory-file-store.ts';
import { migrateLegacyClaudeMemories } from './migrate-claude-memories.ts';

function setUpMigration({ shareMemoriesWithAgents }: { shareMemoriesWithAgents: boolean }) {
  const root = createTemporaryDirectory();
  const repoPath = path.join(root, 'repo');
  const claudeDir = buildClaudeMemoryDirectory(root, repoPath);
  fs.mkdirSync(claudeDir, { recursive: true });
  fs.writeFileSync(
    path.join(claudeDir, 'legacy-rule.md'),
    '---\nname: legacy-rule\ndescription: Legacy rule\ntype: feedback\n---\nKeep it.\n',
  );
  const devaimDir = path.join(root, 'user-data', 'memories');
  return {
    claudeDir,
    devaimDir,
    dependencies: {
      settings: createTestSettings(root, { repoPath, shareMemoriesWithAgents }),
      memoryFiles: createMemoryFileStore({ directory: () => devaimDir }),
      importSource: createClaudeCodeSource({ homedir: root, readMcpServers: () => ({}) }),
    },
  };
}

describe('migrateLegacyClaudeMemories', () => {
  it('migrates Claude Code memories once for upgrading users who had sharing enabled, without re-importing deleted files', () => {
    const { dependencies, devaimDir } = setUpMigration({ shareMemoriesWithAgents: true });

    const first = migrateLegacyClaudeMemories(dependencies);
    assert.deepEqual(first, { importedCount: 1, skippedCount: 0 });
    assert.equal(fs.existsSync(path.join(devaimDir, 'legacy-rule.md')), true);
    assert.match(fs.readFileSync(path.join(devaimDir, 'MEMORY.md'), 'utf8'), /legacy-rule\.md/);

    dependencies.memoryFiles.remove('legacy-rule.md');
    const second = migrateLegacyClaudeMemories(dependencies);
    assert.deepEqual(second, { importedCount: 0, skippedCount: 0 });
    assert.equal(fs.existsSync(path.join(devaimDir, 'legacy-rule.md')), false);
  });

  it('leaves fresh users who did not enable sharing untouched so they can choose Settings -> Import', () => {
    const { dependencies, devaimDir } = setUpMigration({ shareMemoriesWithAgents: false });

    const outcome = migrateLegacyClaudeMemories(dependencies);

    assert.deepEqual(outcome, { importedCount: 0, skippedCount: 0 });
    assert.equal(fs.existsSync(devaimDir), false);
    assert.equal(dependencies.settings.hasMigratedClaudeMemories(), true);
  });

  it('ignores malformed unrelated ~/.claude/settings.json during startup migration', () => {
    const { dependencies, claudeDir, devaimDir } = setUpMigration({ shareMemoriesWithAgents: true });
    const claudeRoot = path.resolve(claudeDir, '..', '..', '..');
    fs.writeFileSync(path.join(claudeRoot, 'settings.json'), '{ invalid json');

    const outcome = migrateLegacyClaudeMemories(dependencies);

    assert.deepEqual(outcome, { importedCount: 1, skippedCount: 0 });
    assert.equal(fs.existsSync(path.join(devaimDir, 'legacy-rule.md')), true);
  });
});
