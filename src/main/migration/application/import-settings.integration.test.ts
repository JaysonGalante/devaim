import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { CLAUDE_INSTALLER_URL, createClaudeCli } from '#main/integrations/claude-cli.ts';
import { createMemoryFileStore } from '#main/memories/infrastructure/memory-file-store.ts';
import { createScriptedConfirmation, createTestSettings, createTestSystem } from '#test-support/fakes.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createClaudeCodeSource } from '../infrastructure/claude-code-source.ts';
import { createOpencodeConfigTarget } from '../infrastructure/opencode-config-target.ts';
import { applyImport, scanImport } from './import-settings.ts';

function setUpClaudeCodeHome(confirmationAnswers: boolean[] = []) {
  const homedir = createTemporaryDirectory();
  const write = (relativePath: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(homedir, relativePath)), { recursive: true });
    fs.writeFileSync(path.join(homedir, relativePath), content);
  };
  write('.claude/CLAUDE.md', 'Answer in short sentences.');
  write(
    '.claude/settings.json',
    JSON.stringify({ permissions: { allow: ['Bash(git status:*)'], deny: ['Bash(git push:*)'] }, effortLevel: 'high', autoMode: true }),
  );
  write('.claude/commands/release.md', 'Flip the release flags.');
  write('.claude/agents/reviewer.md', '---\nname: reviewer\ndescription: Reviews code\n---\nYou review code.\n');
  write('.claude.json', JSON.stringify({ mcpServers: { trello: { command: 'npx', args: ['-y', 'trello-mcp'] } } }));
  const opencodeDir = path.join(homedir, '.config', 'opencode');
  const claude = createClaudeCli({ homedir, installerUrl: CLAUDE_INSTALLER_URL, findExecutable: () => null });
  return {
    opencodeDir,
    dependencies: {
      settings: createTestSettings(homedir, { repoPath: path.join(homedir, 'repo') }),
      memoryFiles: createMemoryFileStore(),
      system: createTestSystem({ homedir }),
      confirmation: createScriptedConfirmation(confirmationAnswers),
      importSource: createClaudeCodeSource({ homedir, readMcpServers: claude.readMcpServers }),
      opencodeConfig: createOpencodeConfigTarget(opencodeDir),
    },
  };
}

describe('scanImport', () => {
  it('counts what Claude Code has to import', () => {
    const { dependencies } = setUpClaudeCodeHome();

    const scan = scanImport(dependencies);

    assert.equal(scan.source, 'Claude Code');
    assert.deepEqual(Object.fromEntries(scan.items.map((item) => [item.id, item.count])), {
      memories: 0,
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
    const itemIds = ['instructions', 'mcp-servers', 'permissions', 'commands', 'agents', 'agent-defaults'] as const;
    await applyImport(dependencies, [...itemIds]);

    const results = await applyImport(dependencies, [...itemIds]);

    assert.deepEqual(
      results?.map((result) => result.importedCount),
      [0, 0, 0, 0, 0, 0],
    );
  });

  it('writes nothing when the user cancels', async () => {
    const { dependencies, opencodeDir } = setUpClaudeCodeHome([false]);

    const results = await applyImport(dependencies, ['instructions', 'mcp-servers']);

    assert.equal(results, null);
    assert.equal(fs.existsSync(opencodeDir), false);
  });

  it('leaves an OpenCode config with comments untouched', async () => {
    const { dependencies, opencodeDir } = setUpClaudeCodeHome([true]);
    const commentedConfig = '{\n  // my servers\n  "mcp": {}\n}\n';
    fs.mkdirSync(opencodeDir, { recursive: true });
    fs.writeFileSync(path.join(opencodeDir, 'opencode.jsonc'), commentedConfig);

    const results = await applyImport(dependencies, ['mcp-servers']);

    assert.equal(results?.[0]?.importedCount, 0);
    assert.equal(results?.[0]?.note?.key, 'The OpenCode config has comments, so devaim did not change it. Add these entries by hand.');
    assert.equal(fs.readFileSync(path.join(opencodeDir, 'opencode.jsonc'), 'utf8'), commentedConfig);
  });
});
