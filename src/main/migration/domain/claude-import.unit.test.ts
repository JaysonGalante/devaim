import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { appendImportedInstructions, buildPermissionRules, convertClaudeAgent, mergeMissingEntries } from './claude-import.ts';

describe('buildPermissionRules', () => {
  it('converts Bash permission rules, deny winning over allow', () => {
    const permissions = { allow: ['Bash(git status:*)', 'Bash(npm test)', 'Read(*)', 'Bash(git push:*)'], deny: ['Bash(git push:*)'] };

    const rules = buildPermissionRules(permissions);

    assert.deepEqual(rules, { 'git status *': 'allow', 'npm test': 'allow', 'git push *': 'deny' });
  });
});

describe('mergeMissingEntries', () => {
  it('adds only the missing entries', () => {
    const result = mergeMissingEntries({ a: 1 }, { a: 2, b: 3 });

    assert.deepEqual(result, { merged: { a: 1, b: 3 }, addedCount: 1, skippedCount: 1 });
  });
});

describe('convertClaudeAgent', () => {
  it('turns a Claude subagent into an OpenCode subagent', () => {
    const claudeAgent = '---\nname: reviewer\ndescription: Reviews code\ntools: Read\n---\nYou review code.\n';

    const opencodeAgent = convertClaudeAgent(claudeAgent);

    assert.equal(opencodeAgent, '---\ndescription: Reviews code\nmode: subagent\n---\n\nYou review code.\n');
  });
});

describe('appendImportedInstructions', () => {
  it('appends the instructions under a marker', () => {
    const content = appendImportedInstructions('# Mine', 'Be brief.', 'Claude Code');

    assert.equal(content, '# Mine\n\n<!-- Imported from Claude Code by devaim -->\n\nBe brief.\n');
  });

  it('appends nothing when the instructions were already imported', () => {
    const importedContent = '# Mine\n\n<!-- Imported from Claude Code by devaim -->\n\nBe brief.\n';

    const content = appendImportedInstructions(importedContent, 'Be brief.', 'Claude Code');

    assert.equal(content, null);
  });
});
