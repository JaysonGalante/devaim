import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { CLAUDE_INSTALLER_URL, createClaudeCli } from '#main/integrations/claude-cli.ts';
import { buildClaudeMemoryDirectory } from '#main/memories/domain/memory.ts';
import { createMemoryFileStore } from '#main/memories/infrastructure/memory-file-store.ts';
import { createScriptedConfirmation, createTestSettings } from '#test-support/fakes.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createClaudeCodeSource } from '../infrastructure/claude-code-source.ts';
import { createOpencodeConfigTarget } from '../infrastructure/opencode-config-target.ts';
import { applyImport, scanImport } from './import-settings.ts';

function setUpClaudeCodeHome(confirmationAnswers: boolean[] = []) {
  const homedir = createTemporaryDirectory();
  const repoPath = path.join(homedir, 'repo');
  const devaimMemoriesDir = path.join(homedir, 'devaim-memories');
  const write = (filePath: string, content: string) => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  };
  write(path.join(homedir, '.claude/CLAUDE.md'), 'Answer in short sentences.');
  write(
    path.join(homedir, '.claude/settings.json'),
    JSON.stringify({ permissions: { allow: ['Bash(git status:*)'], deny: ['Bash(git push:*)'] }, effortLevel: 'high', autoMode: true }),
  );
  write(path.join(homedir, '.claude/commands/release.md'), 'Flip the release flags.');
  write(path.join(homedir, '.claude/agents/reviewer.md'), '---\nname: reviewer\ndescription: Reviews code\n---\nYou review code.\n');
  write(path.join(homedir, '.claude.json'), JSON.stringify({ mcpServers: { trello: { command: 'npx', args: ['-y', 'trello-mcp'] } } }));
  const claudeMemoryDir = buildClaudeMemoryDirectory(homedir, repoPath);
  write(
    path.join(claudeMemoryDir, 'MEMORY.md'),
    '# Memory index\n\n- [Testing rules](feedback_testing.md) — Keep integration tests real\n',
  );
  write(
    path.join(claudeMemoryDir, 'feedback_testing.md'),
    '---\nname: feedback_testing\ndescription: Keep integration tests real\ntype: feedback\n---\n\nNever mock the database.\n',
  );
  const opencodeDir = path.join(homedir, '.config', 'opencode');
  const claude = createClaudeCli({ homedir, installerUrl: CLAUDE_INSTALLER_URL, findExecutable: () => null });
  return {
    homedir,
    repoPath,
    claudeMemoryDir,
    devaimMemoriesDir,
    opencodeDir,
    write,
    dependencies: {
      settings: createTestSettings(homedir, { repoPath }),
      memoryFiles: createMemoryFileStore({ directory: () => devaimMemoriesDir }),
      confirmation: createScriptedConfirmation(confirmationAnswers),
      importSource: createClaudeCodeSource({ homedir, readMcpServers: claude.readMcpServers }),
      opencodeConfig: createOpencodeConfigTarget(opencodeDir),
    },
  };
}

describe('scanImport', () => {
  it('counts what Claude Code has to import, including Claude Code memories across configured repositories', () => {
    const { dependencies, homedir, write } = setUpClaudeCodeHome();
    const secondRepoPath = path.join(homedir, 'second-repo');
    const [defaultRepo] = dependencies.settings.fetch().repositories;
    assert.ok(defaultRepo);
    dependencies.settings.saveRepositories(
      [defaultRepo, { id: 'repo-2', path: secondRepoPath, worktreeDir: path.join(homedir, 'wt2'), baseBranch: 'main', setupCommand: '' }],
      defaultRepo.id,
    );
    write(
      path.join(buildClaudeMemoryDirectory(homedir, secondRepoPath), 'deploy-notes.md'),
      '---\nname: deploy-notes\ndescription: Deploy Fridays off\ntype: project\n---\nNo Friday deploys.\n',
    );

    const scan = scanImport(dependencies);

    assert.equal(scan.source, 'Claude Code');
    assert.deepEqual(Object.fromEntries(scan.items.map((item) => [item.id, item.count])), {
      memories: 2,
      instructions: 1,
      'mcp-servers': 1,
      permissions: 2,
      commands: 1,
      agents: 1,
      'plugin-skills': 0,
      'agent-defaults': 2,
    });
  });
});

describe('applyImport', () => {
  it('copies Claude Code memories into devaim storage without modifying Claude Code files or overwriting existing devaim memories', async () => {
    const { dependencies, claudeMemoryDir, devaimMemoriesDir } = setUpClaudeCodeHome([true]);
    dependencies.memoryFiles.write('existing.md', '---\nname: existing\ndescription: Mine\nmetadata:\n  type: user\n---\nKeep.\n');

    const results = await applyImport(dependencies, ['memories']);

    assert.deepEqual(results, [
      { id: 'memories', label: 'domain.importItems.memories.label', importedCount: 1, skippedCount: 0, note: null },
    ]);
    assert.equal(dependencies.settings.fetch().shareMemoriesWithAgents, true);
    assert.match(fs.readFileSync(path.join(devaimMemoriesDir, 'feedback_testing.md'), 'utf8'), /Never mock the database\./);
    assert.match(fs.readFileSync(path.join(devaimMemoriesDir, 'MEMORY.md'), 'utf8'), /feedback_testing\.md/);
    assert.match(fs.readFileSync(path.join(claudeMemoryDir, 'feedback_testing.md'), 'utf8'), /Never mock the database\./);
  });

  it('writes the instructions, servers, permissions, commands and agents to the OpenCode config, in the shape OpenCode 1 reads too', async () => {
    const { dependencies, opencodeDir } = setUpClaudeCodeHome([true]);

    await applyImport(dependencies, ['instructions', 'mcp-servers', 'permissions', 'commands', 'agents', 'agent-defaults']);

    const config = JSON.parse(fs.readFileSync(path.join(opencodeDir, 'opencode.json'), 'utf8'));
    assert.deepEqual(
      { mcp: config.mcp, permission: config.permission, permissions: config.permissions },
      {
        mcp: { trello: { type: 'local', command: ['npx', '-y', 'trello-mcp'] } },
        permission: { bash: { 'git status *': 'allow', 'git push *': 'deny' } },
        permissions: undefined,
      },
    );
    assert.match(fs.readFileSync(path.join(opencodeDir, 'AGENTS.md'), 'utf8'), /Answer in short sentences\./);
    assert.equal(fs.readFileSync(path.join(opencodeDir, 'command', 'release.md'), 'utf8'), 'Flip the release flags.');
    assert.match(fs.readFileSync(path.join(opencodeDir, 'agent', 'reviewer.md'), 'utf8'), /mode: subagent/);
    assert.equal(dependencies.settings.fetch().defaultVariant, 'high');
    assert.equal(dependencies.settings.fetch().defaultAutoMode, true);
  });

  it('imports nothing twice', async () => {
    const { dependencies } = setUpClaudeCodeHome([true, true]);
    const itemIds = ['memories', 'instructions', 'mcp-servers', 'permissions', 'commands', 'agents', 'agent-defaults'] as const;
    await applyImport(dependencies, [...itemIds]);

    const results = await applyImport(dependencies, [...itemIds]);

    assert.deepEqual(
      results?.map((result) => result.importedCount),
      [0, 0, 0, 0, 0, 0, 0],
    );
  });

  it('writes nothing when the user cancels', async () => {
    const { dependencies, opencodeDir, devaimMemoriesDir } = setUpClaudeCodeHome([false]);

    const results = await applyImport(dependencies, ['memories', 'instructions', 'mcp-servers']);

    assert.equal(results, null);
    assert.equal(fs.existsSync(opencodeDir), false);
    assert.equal(fs.existsSync(devaimMemoriesDir), false);
  });

  it('leaves an OpenCode config with comments untouched', async () => {
    const { dependencies, opencodeDir } = setUpClaudeCodeHome([true]);
    const commentedConfig = '{\n  // my servers\n  "mcp": {}\n}\n';
    fs.mkdirSync(opencodeDir, { recursive: true });
    fs.writeFileSync(path.join(opencodeDir, 'opencode.jsonc'), commentedConfig);

    const results = await applyImport(dependencies, ['mcp-servers']);

    assert.equal(results?.[0]?.importedCount, 0);
    assert.equal(results?.[0]?.note?.key, 'errors.connectors.commentedConfigEntries');
    assert.equal(fs.readFileSync(path.join(opencodeDir, 'opencode.jsonc'), 'utf8'), commentedConfig);
  });
});
