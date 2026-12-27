import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { buildClaudeMemoryDirectory } from '#main/memories/domain/memory.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim, listShownConfirmations } from './support/launch-devaim.ts';
import { countMainProcessCalls } from './support/main-process-calls.ts';
import { openSettingsSection, showSettingsSection } from './support/settings-steps.ts';
import { waitUntil } from './support/wait-until.ts';

interface MemoryFile {
  fileName: string;
  content: string;
}

const CI_MEMORY: MemoryFile = {
  fileName: 'keep-ci-green.md',
  content: '---\nname: keep-ci-green\ndescription: Run the checks before pushing\ntype: feedback\n---\n\nRun npm test locally.\n',
};
const PR_MEMORY: MemoryFile = {
  fileName: 'prefer-small-prs.md',
  content: '---\nname: prefer-small-prs\ndescription: Split big changes\ntype: project\n---\n\nOne concern per PR.\n',
};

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
    assert.equal(await devaim.page.getByRole('switch', { name: 'Share my memories with the agents', exact: true }).isChecked(), true);
  });
});

describe('Settings → Memories', () => {
  it('lists the memories of their folder, the last changed first, and reads them again each time the section shows', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    writeMemoryFile(devaim, CI_MEMORY, hoursAgo(5));
    await openSettingsSection(devaim, devaim.t('settings.memories.title'));
    await devaim.page.getByText(findMemoryFolder(devaim), { exact: true }).waitFor();
    await findMemory(devaim, 'keep-ci-green').waitFor();
    const countReads = await countMainProcessCalls(devaim.app, 'listMemories');

    writeMemoryFile(devaim, PR_MEMORY, hoursAgo(1));
    await showSettingsSection(devaim, devaim.t('settings.appearance.title'));
    await showSettingsSection(devaim, devaim.t('settings.memories.title'));
    await findMemory(devaim, 'prefer-small-prs').waitFor();

    assert.deepEqual(
      { reads: await countReads(), list: await findMemoryList(devaim).ariaSnapshot() },
      {
        reads: 1,
        list: [
          '- list "Memories":',
          '  - listitem:',
          '    - button "prefer-small-prs project Split big changes"',
          '  - listitem:',
          '    - button "keep-ci-green feedback Run the checks before pushing"',
        ].join('\n'),
      },
    );
  });

  it('finds the memories by their name or their description', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    writeMemoryFile(devaim, CI_MEMORY, hoursAgo(5));
    writeMemoryFile(devaim, PR_MEMORY, hoursAgo(1));
    await openSettingsSection(devaim, devaim.t('settings.memories.title'));
    await findMemory(devaim, 'keep-ci-green').waitFor();
    const search = devaim.page.getByRole('searchbox', { name: devaim.t('settings.memories.search'), exact: true });

    const shownByQuery: Record<string, string[]> = {};
    for (const query of ['SMALL', ' checks ', 'no such memory', '']) {
      await search.fill(query);
      shownByQuery[query] = await findMemoryList(devaim).getByRole('listitem').allInnerTexts();
    }

    assert.deepEqual(
      Object.fromEntries(Object.entries(shownByQuery).map(([query, items]) => [query, items.map((item) => item.split('\n')[0])])),
      {
        SMALL: ['prefer-small-prs'],
        ' checks ': ['keep-ci-green'],
        'no such memory': [devaim.t('settings.memories.empty')],
        '': ['prefer-small-prs', 'keep-ci-green'],
      },
    );
  });

  it('opens a memory to edit it, saves it, and says why a save fails', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const filePath = writeMemoryFile(devaim, CI_MEMORY, hoursAgo(5));
    await openSettingsSection(devaim, devaim.t('settings.memories.title'));

    await findMemory(devaim, 'keep-ci-green').click();
    const content = devaim.page.getByLabel(devaim.t('settings.memories.contentLabel', { file: CI_MEMORY.fileName }), { exact: true });
    await content.waitFor();
    const opened = {
      heading: await devaim.page.getByRole('heading', { level: 3 }).allInnerTexts(),
      content: await content.inputValue(),
      status: await devaim.page
        .getByRole('status')
        .filter({ hasText: /^Changed / })
        .innerText(),
    };
    await content.fill(`${CI_MEMORY.content}How to apply: before each push.\n`);
    await devaim.page.getByRole('button', { name: devaim.t('common.save'), exact: true }).click();
    await devaim.page.getByText(devaim.t('settings.memories.saved'), { exact: true }).waitFor();
    const saved = fs.readFileSync(filePath, 'utf8');
    fs.rmSync(filePath);
    await devaim.page.getByRole('button', { name: devaim.t('common.save'), exact: true }).click();

    await devaim.page.getByText(`The memory ${CI_MEMORY.fileName} does not exist.`, { exact: true }).waitFor();
    assert.deepEqual(
      { opened, saved },
      {
        opened: { heading: [CI_MEMORY.fileName], content: CI_MEMORY.content, status: 'Changed 5 hours ago' },
        saved: `${CI_MEMORY.content}How to apply: before each push.\n`,
      },
    );
  });

  it('keeps a memory when its deletion is not confirmed, and deletes it once confirmed', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const filePath = writeMemoryFile(devaim, CI_MEMORY, hoursAgo(5));
    await openSettingsSection(devaim, devaim.t('settings.memories.title'));
    await findMemory(devaim, 'keep-ci-green').click();
    const content = devaim.page.getByLabel(devaim.t('settings.memories.contentLabel', { file: CI_MEMORY.fileName }), { exact: true });
    await content.waitFor();

    await answerNextConfirmation(devaim.app, false);
    await devaim.page.getByRole('button', { name: devaim.t('common.delete'), exact: true }).click();
    await waitUntil(async () => (await listShownConfirmations(devaim.app)).length === 1);
    const notConfirmed = {
      confirmations: await listShownConfirmations(devaim.app),
      isContentShown: await content.isVisible(),
      isFileKept: fs.existsSync(filePath),
    };
    await answerNextConfirmation(devaim.app, true);
    await devaim.page.getByRole('button', { name: devaim.t('common.delete'), exact: true }).click();

    await devaim.page.getByText(devaim.t('settings.memories.deleted'), { exact: true }).waitFor();
    await findMemoryList(devaim).getByText(devaim.t('settings.memories.empty'), { exact: true }).waitFor();
    assert.deepEqual(
      { notConfirmed, isFileKept: fs.existsSync(filePath) },
      {
        notConfirmed: {
          confirmations: [
            {
              message: devaim.t('settings.memories.deleteConfirm', { file: CI_MEMORY.fileName }),
              detail: devaim.t('settings.memories.deleteDetails'),
              buttons: [devaim.t('settings.memories.deleteMemory'), devaim.t('common.cancel')],
            },
          ],
          isContentShown: true,
          isFileKept: true,
        },
        isFileKept: false,
      },
    );
  });

  it('says why a memory cannot be created, and keeps what was typed', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const filePath = writeMemoryFile(devaim, CI_MEMORY, hoursAgo(5));
    await openSettingsSection(devaim, devaim.t('settings.memories.title'));
    await findMemory(devaim, 'keep-ci-green').waitFor();

    await devaim.page.getByRole('button', { name: devaim.t('settings.memories.newMemory'), exact: true }).click();
    const name = devaim.page.getByLabel(devaim.t('common.name'), { exact: true });
    const isNameFocused = await name.evaluate((input) => input === document.activeElement);
    await name.fill('keep-ci-green');
    await devaim.page.getByLabel(devaim.t('settings.memories.typeLabel'), { exact: true }).selectOption('project');
    await devaim.page.getByLabel(devaim.t('settings.memories.descriptionLabel'), { exact: true }).fill('Another one');
    await devaim.page.getByRole('button', { name: devaim.t('settings.memories.create'), exact: true }).click();

    await devaim.page
      .getByRole('alert')
      .filter({ hasText: devaim.t('errors.memories.nameTaken', { name: 'keep-ci-green' }) })
      .waitFor();
    assert.deepEqual(
      {
        isNameFocused,
        name: await name.inputValue(),
        description: await devaim.page.getByLabel(devaim.t('settings.memories.descriptionLabel'), { exact: true }).inputValue(),
        file: fs.readFileSync(filePath, 'utf8'),
      },
      { isNameFocused: true, name: 'keep-ci-green', description: 'Another one', file: CI_MEMORY.content },
    );
  });

  it('saves whether the agents read the memories', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, devaim.t('settings.memories.title'));
    const share = findShareSwitch(devaim);
    const isCheckedFirst = await share.isChecked();

    await share.click();
    await waitUntil(() => readSettings(devaim).shareMemoriesWithAgents === true);
    const sharedOnce = readSettings(devaim).shareMemoriesWithAgents;
    await share.click();
    await waitUntil(() => readSettings(devaim).shareMemoriesWithAgents === false);

    assert.deepEqual(
      { isCheckedFirst, sharedOnce, sharedTwice: readSettings(devaim).shareMemoriesWithAgents },
      { isCheckedFirst: false, sharedOnce: true, sharedTwice: false },
    );
  });

  it('turns the switch back and says why when it cannot be saved', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, devaim.t('settings.memories.title'));
    const share = findShareSwitch(devaim);
    const userData = path.join(devaim.rootPath, 'user-data');

    fs.chmodSync(userData, 0o555);
    try {
      await share.click();
      await devaim.page
        .getByRole('status')
        .filter({ hasText: /^EACCES: permission denied/ })
        .waitFor();
    } finally {
      fs.chmodSync(userData, 0o755);
    }

    assert.deepEqual(
      { isChecked: await share.isChecked(), shared: readSettings(devaim).shareMemoriesWithAgents },
      { isChecked: false, shared: undefined },
    );
  });

  it('says why a memory cannot be opened', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const filePath = writeMemoryFile(devaim, CI_MEMORY, hoursAgo(5));
    await openSettingsSection(devaim, devaim.t('settings.memories.title'));
    await findMemory(devaim, 'keep-ci-green').waitFor();

    fs.chmodSync(filePath, 0o000);
    try {
      await findMemory(devaim, 'keep-ci-green').click();
      await devaim.page
        .getByRole('alert')
        .filter({ hasText: /^EACCES: permission denied, open/ })
        .waitFor();
    } finally {
      fs.chmodSync(filePath, 0o644);
    }

    assert.deepEqual(await devaim.page.getByRole('heading', { level: 3 }).allInnerTexts(), [CI_MEMORY.fileName]);
  });

  it('says why a memory cannot be deleted, and keeps it open', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const filePath = writeMemoryFile(devaim, CI_MEMORY, hoursAgo(5));
    await openSettingsSection(devaim, devaim.t('settings.memories.title'));
    await findMemory(devaim, 'keep-ci-green').click();
    const content = devaim.page.getByLabel(devaim.t('settings.memories.contentLabel', { file: CI_MEMORY.fileName }), { exact: true });
    await content.waitFor();

    fs.chmodSync(findMemoryFolder(devaim), 0o555);
    try {
      await answerNextConfirmation(devaim.app, true);
      await devaim.page.getByRole('button', { name: devaim.t('common.delete'), exact: true }).click();
      await devaim.page
        .getByRole('status')
        .filter({ hasText: /^EACCES, Permission denied: / })
        .waitFor();
    } finally {
      fs.chmodSync(findMemoryFolder(devaim), 0o755);
    }

    assert.deepEqual(
      { isContentShown: await content.isVisible(), isFileKept: fs.existsSync(filePath) },
      { isContentShown: true, isFileKept: true },
    );
  });

  // #183, case 2: a failed import only marks the settings stale, and Memories must not show those of before. Settings
  // opens straight on Import, so that no screen shown before, such as Accounts, reads the settings again on that mark.
  it('shows the memories shared after an import from Claude Code that fails once it imported them', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const homeDirectory = path.join(devaim.rootPath, 'home');
    const claudeMemoryDirectory = buildClaudeMemoryDirectory(homeDirectory, devaim.repoPath);
    fs.mkdirSync(claudeMemoryDirectory, { recursive: true });
    fs.writeFileSync(path.join(claudeMemoryDirectory, CI_MEMORY.fileName), CI_MEMORY.content);
    fs.mkdirSync(path.join(homeDirectory, '.claude', 'commands'), { recursive: true });
    fs.writeFileSync(path.join(homeDirectory, '.claude', 'commands', 'review.md'), '# Review\n\nReview the diff.\n');
    const commandDirectory = path.join(homeDirectory, '.config', 'opencode', 'command');
    fs.mkdirSync(commandDirectory, { recursive: true });
    await devaim.page.evaluate(() => {
      localStorage.setItem('settingsSection', 'import');
    });
    await devaim.page.reload();
    await devaim.page
      .getByRole('complementary')
      .getByRole('button', { name: devaim.t('common.settings'), exact: true })
      .click();
    const importButton = devaim.page.getByRole('button', { name: devaim.t('settings.import.importSelected'), exact: true });
    await devaim.page.getByRole('checkbox', { name: devaim.t('domain.importItems.memories.label'), exact: true }).waitFor();

    fs.chmodSync(commandDirectory, 0o555);
    try {
      await answerNextConfirmation(devaim.app, true);
      await importButton.click();
      await devaim.page
        .getByRole('alert')
        .filter({ hasText: /^EACCES: permission denied, open/ })
        .waitFor();
    } finally {
      fs.chmodSync(commandDirectory, 0o755);
    }
    await showSettingsSection(devaim, devaim.t('settings.memories.title'));
    await findMemory(devaim, 'keep-ci-green').waitFor();

    assert.deepEqual(
      { isChecked: await findShareSwitch(devaim).isChecked(), shared: readSettings(devaim).shareMemoriesWithAgents },
      { isChecked: true, shared: true },
    );
  });
});

function findShareSwitch(devaim: DevaimSession) {
  return devaim.page.getByRole('switch', { name: devaim.t('settings.memories.share'), exact: true });
}

function findMemoryFolder(devaim: DevaimSession): string {
  return path.join(devaim.rootPath, 'user-data', 'memories');
}

// Writes a memory as an agent would, outside devaim, last changed at the given time.
function writeMemoryFile(devaim: DevaimSession, { fileName, content }: MemoryFile, modifiedAt: Date): string {
  const filePath = path.join(findMemoryFolder(devaim), fileName);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
  fs.utimesSync(filePath, modifiedAt, modifiedAt);
  return filePath;
}

function hoursAgo(hours: number): Date {
  return new Date(Date.now() - hours * 3_600_000);
}

function findMemoryList(devaim: DevaimSession) {
  return devaim.page.getByRole('list', { name: devaim.t('settings.memories.title'), exact: true });
}

function findMemory(devaim: DevaimSession, name: string) {
  return findMemoryList(devaim).getByRole('button', { name: new RegExp(`^${name} `) });
}

function readSettings(devaim: DevaimSession): { shareMemoriesWithAgents?: boolean } {
  return JSON.parse(fs.readFileSync(path.join(devaim.rootPath, 'user-data', 'settings.json'), 'utf8')) as {
    shareMemoriesWithAgents?: boolean;
  };
}
