import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { buildClaudeMemoryDirectory } from '#main/memories/domain/memory.ts';
import { answerNextConfirmation, launchDevaim } from './support/launch-devaim.ts';

describe('devaim-owned memories', () => {
  it('creates, edits, and deletes memories in devaim storage without Claude Code installed', async () => {
    const devaim = await launchDevaim({ claudeCode: 'missing' });
    after(() => devaim.close());
    const userDataMemories = path.join(devaim.rootPath, 'user-data', 'memories');
    const claudeDir = path.join(devaim.rootPath, 'home', '.claude');

    await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
    await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Memories' }).click();

    await devaim.page.getByText(userDataMemories, { exact: true }).waitFor();
    await devaim.page.getByRole('button', { name: 'New memory' }).click();
    await devaim.page.getByLabel('Name').fill('always-run-checks');
    await devaim.page.getByLabel('Type').selectOption('feedback');
    await devaim.page.getByLabel('Description').fill('Run typecheck before pushing');
    await devaim.page.getByLabel('Memory', { exact: true }).fill('Why: avoids broken CI runs.');
    await devaim.page.getByRole('button', { name: 'Create memory' }).click();

    const editor = devaim.page.getByLabel('Content of always-run-checks.md');
    await editor.waitFor();
    assert.equal(fs.existsSync(claudeDir), false);
    assert.equal(fs.existsSync(path.join(userDataMemories, 'always-run-checks.md')), true);
    assert.match(fs.readFileSync(path.join(userDataMemories, 'MEMORY.md'), 'utf8'), /always-run-checks\.md/);

    await editor.fill(`${await editor.inputValue()}\nHow to apply: run npm run typecheck.\n`);
    await devaim.page.getByRole('button', { name: 'Save', exact: true }).click();
    await devaim.page.getByText('Saved.', { exact: true }).waitFor();
    assert.match(fs.readFileSync(path.join(userDataMemories, 'always-run-checks.md'), 'utf8'), /How to apply/);

    await answerNextConfirmation(devaim.app, true);
    await devaim.page.getByRole('button', { name: 'Delete', exact: true }).click();
    await devaim.page.getByText('The memory was deleted.', { exact: true }).waitFor();
    assert.equal(fs.existsSync(path.join(userDataMemories, 'always-run-checks.md')), false);
  });

  it('imports memories from Claude Code into devaim storage without duplicating or modifying Claude Code files', async () => {
    const devaim = await launchDevaim({ claudeCode: 'missing' });
    after(() => devaim.close());
    const homeDir = path.join(devaim.rootPath, 'home');
    const claudeMemoryDir = buildClaudeMemoryDirectory(homeDir, devaim.repoPath);
    fs.mkdirSync(claudeMemoryDir, { recursive: true });
    const claudeMemoryContent = '---\nname: feedback_ci\ndescription: Keep CI green\ntype: feedback\n---\n\nRun tests locally.\n';
    fs.writeFileSync(path.join(claudeMemoryDir, 'feedback_ci.md'), claudeMemoryContent);

    await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
    await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Import' }).click();

    await devaim.page.getByRole('listitem').filter({ hasText: 'Memories' }).getByText('1', { exact: true }).waitFor();
    await answerNextConfirmation(devaim.app, true);
    await devaim.page.getByRole('button', { name: devaim.t('settings.import.importSelected') }).click();
    await devaim.page.getByText(devaim.t('settings.import.result', { imported: 1, skipped: 0 }), { exact: true }).waitFor();

    const userDataMemories = path.join(devaim.rootPath, 'user-data', 'memories');
    assert.equal(fs.readFileSync(path.join(userDataMemories, 'feedback_ci.md'), 'utf8'), claudeMemoryContent);
    assert.equal(fs.readFileSync(path.join(claudeMemoryDir, 'feedback_ci.md'), 'utf8'), claudeMemoryContent);

    await answerNextConfirmation(devaim.app, true);
    await devaim.page.getByRole('button', { name: devaim.t('settings.import.importSelected') }).click();
    await devaim.page.getByText(devaim.t('settings.import.result', { imported: 0, skipped: 1 }), { exact: true }).waitFor();

    await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Memories' }).click();
    await devaim.page
      .getByRole('list', { name: 'Memories' })
      .getByRole('button', { name: /feedback_ci/ })
      .waitFor();
    assert.equal(await devaim.page.getByRole('switch', { name: 'Share my memories with the agents' }).isChecked(), true);
  });
});
