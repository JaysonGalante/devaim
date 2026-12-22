import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { MessageKey } from '#shared/i18n/text.ts';
import {
  type DevaimSession,
  answerNextConfirmation,
  holdNextConfirmation,
  launchDevaim,
  listShownConfirmations,
  releaseConfirmation,
} from './support/launch-devaim.ts';
import { openSettingsSection } from './support/settings-steps.ts';
import { waitUntil } from './support/wait-until.ts';

// The items devaim can import from Claude Code, in the order the section lists them.
const ITEMS = {
  memories: 'domain.importItems.memories',
  instructions: 'domain.importItems.instructions',
  mcpServers: 'domain.importItems.mcpServers',
  permissions: 'domain.importItems.permissions',
  commands: 'domain.importItems.commands',
  agents: 'domain.importItems.agents',
  pluginSkills: 'domain.importItems.pluginSkills',
  agentDefaults: 'domain.importItems.agentDefaults',
} as const;
type Item = keyof typeof ITEMS;

describe('Settings → Import', () => {
  it('shows what Claude Code holds: each item found checked with its count, the others greyed out', async () => {
    const { devaim } = await launchWithClaudeCodeSetup();
    await openImport(devaim);
    const rows = await describeRows(devaim);
    const checkboxesNamedByLabel = await Promise.all(
      (Object.keys(ITEMS) as Item[]).map((item) => devaim.page.getByRole('checkbox', { name: label(devaim, item), exact: true }).count()),
    );

    const isOffWithoutItems = await uncheckAndRead(devaim, ['instructions', 'permissions', 'commands', 'agents', 'agentDefaults']);
    await findCheckbox(devaim, 'commands').check();

    assert.deepEqual(
      { rows, checkboxesNamedByLabel, isOffWithoutItems, isOffWithCommands: await findImportButton(devaim).isDisabled() },
      {
        rows: [
          describeRow(devaim, 'memories', { count: null, checked: false }),
          describeRow(devaim, 'instructions', { count: 1, checked: true }),
          describeRow(devaim, 'mcpServers', { count: null, checked: false }),
          describeRow(devaim, 'permissions', { count: 1, checked: true }),
          describeRow(devaim, 'commands', { count: 2, checked: true }),
          describeRow(devaim, 'agents', { count: 1, checked: true }),
          describeRow(devaim, 'pluginSkills', { count: null, checked: false }),
          describeRow(devaim, 'agentDefaults', { count: 1, checked: true }),
        ],
        checkboxesNamedByLabel: [1, 1, 1, 1, 1, 1, 1, 1],
        isOffWithoutItems: true,
        isOffWithCommands: false,
      },
    );
  });

  it('leaves the Import button off when Claude Code holds nothing devaim can import', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openImport(devaim);
    const rows = await describeRows(devaim);
    await answerNextConfirmation(devaim.app, true);

    await findImportButton(devaim).click({ force: true });
    // Gives a confirmation that should not come the time to show, so that the list below proves it did not.
    await waitUntil(async () => (await listShownConfirmations(devaim.app)).length > 0, 1_000);

    assert.deepEqual(
      { rows, isOff: await findImportButton(devaim).isDisabled(), confirmations: await listShownConfirmations(devaim.app) },
      {
        rows: (Object.keys(ITEMS) as Item[]).map((item) => describeRow(devaim, item, { count: null, checked: false })),
        isOff: true,
        confirmations: [],
      },
    );
  });

  it('imports the checked items once the user confirms, and says what it imported and what was already there', async () => {
    const { devaim, opencodeDirectory } = await launchWithClaudeCodeSetup();
    const [done, commands, agents] = [devaim.t('settings.import.done'), label(devaim, 'commands'), label(devaim, 'agents')];
    const texts = [done, commands, agents, result(devaim, 2, 0), result(devaim, 1, 0), result(devaim, 0, 2), result(devaim, 0, 1)];
    await openImport(devaim);
    await uncheckAndRead(devaim, ['instructions', 'permissions', 'agentDefaults']);

    await answerNextConfirmation(devaim.app, false);
    await findImportButton(devaim).click();
    await waitUntil(async () => (await listShownConfirmations(devaim.app)).length > 0);
    const cancelled = {
      confirmations: await listShownConfirmations(devaim.app),
      shown: await countShownTexts(devaim, texts),
      copied: listCopiedFiles(opencodeDirectory),
    };
    await answerNextConfirmation(devaim.app, true);
    await findImportButton(devaim).click();
    await devaim.page.getByRole('heading', { name: done, exact: true }).waitFor();
    const imported = { shown: await countShownTexts(devaim, texts), copied: listCopiedFiles(opencodeDirectory) };
    await holdNextConfirmation(devaim.app);
    await findImportButton(devaim).click();
    await waitUntil(async () => (await listShownConfirmations(devaim.app)).length > 0);
    const shownWhileConfirming = await countShownTexts(devaim, texts);
    await releaseConfirmation(devaim.app, true);
    await devaim.page.getByText(result(devaim, 0, 2), { exact: true }).waitFor();

    assert.deepEqual(
      { cancelled, imported, shownWhileConfirming, shownAgain: await countShownTexts(devaim, texts) },
      {
        cancelled: {
          confirmations: [
            {
              message: devaim.t('settings.import.importConfirm', { count: 2, source: 'Claude Code' }),
              detail: devaim.t('settings.import.importDetails'),
              buttons: [devaim.t('settings.import.import'), devaim.t('common.cancel')],
            },
          ],
          shown: { [commands]: 1, [agents]: 1 },
          copied: [],
        },
        imported: {
          shown: { [done]: 1, [commands]: 2, [agents]: 2, [result(devaim, 2, 0)]: 1, [result(devaim, 1, 0)]: 1 },
          copied: ['agent/tester.md', 'command/review.md', 'command/ship.md'],
        },
        shownWhileConfirming: { [done]: 1, [commands]: 2, [agents]: 2, [result(devaim, 2, 0)]: 1, [result(devaim, 1, 0)]: 1 },
        shownAgain: { [done]: 1, [commands]: 2, [agents]: 2, [result(devaim, 0, 2)]: 1, [result(devaim, 0, 1)]: 1 },
      },
    );
  });

  it('scans again each time the section is shown and when the user asks, which forgets the last import', async () => {
    const { devaim, claudeDirectory } = await launchWithClaudeCodeSetup();
    const done = devaim.t('settings.import.done');
    await openImport(devaim);
    await uncheckAndRead(devaim, ['instructions', 'permissions', 'agents', 'agentDefaults']);
    await answerNextConfirmation(devaim.app, true);
    await findImportButton(devaim).click();
    await devaim.page.getByRole('heading', { name: done, exact: true }).waitFor();

    fs.writeFileSync(path.join(claudeDirectory, 'commands', 'deploy.md'), '# Deploy\n');
    await devaim.page.getByRole('button', { name: devaim.t('settings.import.scanAgain'), exact: true }).click();
    await findRow(devaim, 'commands').getByText('3', { exact: true }).waitFor();
    const scannedAgain = { isDoneShown: await isShown(devaim, done), rows: await describeRows(devaim) };
    await uncheckAndRead(devaim, ['agents']);
    fs.writeFileSync(path.join(claudeDirectory, 'commands', 'release.md'), '# Release\n');
    await chooseSection(devaim, devaim.t('settings.appearance.title'));
    await chooseSection(devaim, devaim.t('settings.import.title'));
    await findRow(devaim, 'commands').getByText('4', { exact: true }).waitFor();

    assert.deepEqual(
      { scannedAgain, shownAgain: { isDoneShown: await isShown(devaim, done), rows: await describeRows(devaim) } },
      {
        scannedAgain: { isDoneShown: false, rows: listFoundRows(devaim, 3) },
        shownAgain: { isDoneShown: false, rows: listFoundRows(devaim, 4) },
      },
    );
  });
});

describe('Settings → Import, when Claude Code or OpenCode cannot be used', () => {
  it('says why it could not look at Claude Code, then shows what it holds once the user scans again', async () => {
    const { devaim, claudeDirectory } = await launchWithClaudeCodeSetup();
    const commandsDirectory = path.join(claudeDirectory, 'commands');
    const alert = devaim.page.getByRole('alert');

    fs.chmodSync(commandsDirectory, 0o000);
    try {
      await openImport(devaim, { isScanShown: false });
      await alert.waitFor();
    } finally {
      fs.chmodSync(commandsDirectory, 0o755);
    }
    const failed = {
      alert: (await alert.textContent())?.replace(commandsDirectory, '<commands>'),
      isSourceShown: await isShown(devaim, source(devaim)),
      isImportShown: await isShown(devaim, devaim.t('settings.import.importSelected')),
    };
    await devaim.page.getByRole('button', { name: devaim.t('settings.import.scanAgain'), exact: true }).click();
    await devaim.page.getByRole('heading', { name: source(devaim), exact: true }).waitFor();

    assert.deepEqual(
      { failed, alerts: await devaim.page.getByRole('alert').count(), rows: await describeRows(devaim) },
      {
        failed: { alert: "EACCES: permission denied, scandir '<commands>'", isSourceShown: false, isImportShown: false },
        alerts: 0,
        rows: listFoundRows(devaim, 2),
      },
    );
  });

  it('says why an import failed under the items, keeps them as the user checked them, and shows the next import', async () => {
    const { devaim, opencodeDirectory } = await launchWithClaudeCodeSetup();
    const commandDirectory = path.join(opencodeDirectory, 'command');
    const alert = devaim.page.getByRole('alert');
    await openImport(devaim);
    await uncheckAndRead(devaim, ['instructions', 'permissions', 'agents', 'agentDefaults']);
    fs.mkdirSync(commandDirectory, { recursive: true });

    fs.chmodSync(commandDirectory, 0o555);
    try {
      await answerNextConfirmation(devaim.app, true);
      await findImportButton(devaim).click();
      await alert.waitFor();
    } finally {
      fs.chmodSync(commandDirectory, 0o755);
    }
    const failed = {
      alert: (await alert.textContent())?.replace(/'[^']*'/, '<file>'),
      isDoneShown: await isShown(devaim, devaim.t('settings.import.done')),
      rows: await describeRows(devaim),
    };
    await findImportButton(devaim).click();
    await devaim.page.getByText(result(devaim, 2, 0), { exact: true }).waitFor();

    assert.deepEqual(
      { failed, alerts: await devaim.page.getByRole('alert').count(), copied: listCopiedFiles(opencodeDirectory) },
      {
        failed: {
          alert: 'EACCES: permission denied, open <file>',
          isDoneShown: false,
          rows: listFoundRows(devaim, 2).map((row) => ({ ...row, checked: row.texts[0] === label(devaim, 'commands') })),
        },
        alerts: 0,
        copied: ['command/review.md', 'command/ship.md'],
      },
    );
  });
});

interface Row {
  texts: string[];
  checked: boolean;
  disabled: boolean;
}

// devaim with a Claude Code setup in its home: global instructions, one permission, two commands, one subagent and an
// effort level, but no memory, no MCP server and no plugin.
async function launchWithClaudeCodeSetup(): Promise<{ devaim: DevaimSession; claudeDirectory: string; opencodeDirectory: string }> {
  const devaim = await launchDevaim();
  after(() => devaim.close());
  const homeDirectory = path.join(devaim.rootPath, 'home');
  const claudeDirectory = path.join(homeDirectory, '.claude');
  fs.mkdirSync(path.join(claudeDirectory, 'commands'), { recursive: true });
  fs.mkdirSync(path.join(claudeDirectory, 'agents'));
  fs.writeFileSync(path.join(claudeDirectory, 'CLAUDE.md'), 'Answer in English.\n');
  fs.writeFileSync(
    path.join(claudeDirectory, 'settings.json'),
    JSON.stringify({ permissions: { allow: ['Bash(npm test)'] }, effortLevel: 'high' }),
  );
  fs.writeFileSync(path.join(claudeDirectory, 'commands', 'review.md'), '# Review\n\nReview the diff.\n');
  fs.writeFileSync(path.join(claudeDirectory, 'commands', 'ship.md'), '# Ship\n\nShip the branch.\n');
  fs.writeFileSync(
    path.join(claudeDirectory, 'agents', 'tester.md'),
    '---\nname: tester\ndescription: Runs the tests\n---\n\nRun the tests.\n',
  );
  return { devaim, claudeDirectory, opencodeDirectory: path.join(homeDirectory, '.config', 'opencode') };
}

async function openImport(devaim: DevaimSession, { isScanShown = true } = {}): Promise<void> {
  await openSettingsSection(devaim, devaim.t('settings.import.title'));
  if (isScanShown) await devaim.page.getByRole('heading', { name: source(devaim), exact: true }).waitFor();
}

// Shows a section of the open Settings, from its navigation: opening Settings first would show its last section again.
async function chooseSection(devaim: DevaimSession, sectionLabel: string): Promise<void> {
  await devaim.page
    .getByRole('navigation', { name: devaim.t('settings.view.navLabel') })
    .getByRole('button', { name: sectionLabel })
    .click();
}

// Unchecks these items, then tells whether the Import button is off.
async function uncheckAndRead(devaim: DevaimSession, items: Item[]): Promise<boolean> {
  for (const item of items) await findCheckbox(devaim, item).uncheck();
  return findImportButton(devaim).isDisabled();
}

function findImportButton(devaim: DevaimSession) {
  return devaim.page.getByRole('button', { name: devaim.t('settings.import.importSelected'), exact: true });
}

// The row of an item in what Claude Code holds, found by its name: the results of an import name the items too, in
// rows without a checkbox.
function findRow(devaim: DevaimSession, item: Item) {
  return devaim.page
    .getByRole('listitem')
    .filter({ has: devaim.page.getByText(label(devaim, item), { exact: true }) })
    .filter({ has: devaim.page.getByRole('checkbox') });
}

function findCheckbox(devaim: DevaimSession, item: Item) {
  return findRow(devaim, item).getByRole('checkbox');
}

// Each row of what Claude Code holds: its name, its description and its count, as shown, and its checkbox.
async function describeRows(devaim: DevaimSession): Promise<Row[]> {
  return Promise.all(
    (Object.keys(ITEMS) as Item[]).map(async (item) => {
      const row = findRow(devaim, item);
      const checkbox = row.getByRole('checkbox');
      const texts = (await row.innerText())
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      return { texts, checked: await checkbox.isChecked(), disabled: await checkbox.isDisabled() };
    }),
  );
}

// A row as the section shows it: an item found is shown with its count, and an item not found is greyed out.
function describeRow(devaim: DevaimSession, item: Item, { count, checked }: { count: number | null; checked: boolean }): Row {
  const description = devaim.t(`${ITEMS[item]}.description` as MessageKey);
  const shownCount = count === null ? devaim.t('settings.import.nothingFound') : String(count);
  return { texts: [label(devaim, item), description, shownCount], checked, disabled: count === null };
}

// The rows of the setup written by launchWithClaudeCodeSetup(), with this many commands, as a scan shows them.
function listFoundRows(devaim: DevaimSession, commandCount: number): Row[] {
  return [
    describeRow(devaim, 'memories', { count: null, checked: false }),
    describeRow(devaim, 'instructions', { count: 1, checked: true }),
    describeRow(devaim, 'mcpServers', { count: null, checked: false }),
    describeRow(devaim, 'permissions', { count: 1, checked: true }),
    describeRow(devaim, 'commands', { count: commandCount, checked: true }),
    describeRow(devaim, 'agents', { count: 1, checked: true }),
    describeRow(devaim, 'pluginSkills', { count: null, checked: false }),
    describeRow(devaim, 'agentDefaults', { count: 1, checked: true }),
  ];
}

function label(devaim: DevaimSession, item: Item): string {
  return devaim.t(`${ITEMS[item]}.label` as MessageKey);
}

function source(devaim: DevaimSession): string {
  return devaim.t('settings.import.source', { source: 'Claude Code' });
}

function result(devaim: DevaimSession, imported: number, skipped: number): string {
  return devaim.t('settings.import.result', { imported, skipped });
}

// The commands and subagents an import copied into the global OpenCode config.
function listCopiedFiles(opencodeDirectory: string): string[] {
  return ['agent', 'command']
    .flatMap((folder) => {
      const directory = path.join(opencodeDirectory, folder);
      return fs.existsSync(directory) ? fs.readdirSync(directory).map((fileName) => `${folder}/${fileName}`) : [];
    })
    .sort();
}

async function isShown(devaim: DevaimSession, shownText: string): Promise<boolean> {
  return (await devaim.page.getByText(shownText, { exact: true }).filter({ visible: true }).count()) > 0;
}

// How many times the window shows each of these texts, for those it shows. The sections of Settings shown
// before are in the page too, hidden.
async function countShownTexts(devaim: DevaimSession, texts: string[]): Promise<Record<string, number>> {
  const counts = await Promise.all(
    texts.map(
      async (shownText) => [shownText, await devaim.page.getByText(shownText, { exact: true }).filter({ visible: true }).count()] as const,
    ),
  );
  return Object.fromEntries(counts.filter(([, count]) => count > 0));
}
