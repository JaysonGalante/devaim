import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { ElectronApplication, Locator } from 'playwright';
import type { MessageKey } from '#shared/i18n/text.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim, readFirstWindowBackground } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from './support/project-steps.ts';
import { chooseTheme, openSettingsSection } from './support/settings-steps.ts';
import { waitUntil } from './support/wait-until.ts';

type Scheme = 'dark' | 'light';

const BACKGROUNDS = { dark: 'rgb(30, 31, 34)', light: 'rgb(247, 248, 250)' };
const WINDOW_BACKGROUNDS = { dark: '#1E1F22', light: '#F7F8FA' };
const TEXT_COLORS = { dark: 'rgb(223, 225, 229)', light: 'rgb(31, 35, 40)' };
const BUG_ISSUE = { number: 101, title: 'CSV import ignores the row limit' };
const ONE_DARK_BACKGROUND = 'rgb(40, 44, 52)';
const DARK_KEYWORD = 'rgb(197, 151, 246)';

describe('themes', () => {
  it('shows the saved theme chosen in Settings → Appearance, and the one the user chose when the section opens again', async () => {
    const devaim = await launchDevaim({ settings: { theme: 'dark' } });
    after(() => devaim.close());

    await openSettingsSection(devaim, devaim.t('settings.appearance.title'));
    const savedChoice = await readThemeChoice(devaim);
    await chooseTheme(devaim, 'light');
    await openSettingsSection(devaim, devaim.t('common.notifications'));
    await openSettingsSection(devaim, devaim.t('settings.appearance.title'));

    assert.deepEqual({ savedChoice, laterChoice: await readThemeChoice(devaim) }, { savedChoice: 'dark', laterChoice: 'light' });
  });

  it('switches to the light theme from Settings → Appearance', async () => {
    const devaim = await launchDevaim({ settings: { theme: 'dark' } });
    after(() => devaim.close());

    await chooseTheme(devaim, 'light');

    assert.deepEqual(await readAppliedTheme(devaim), { isLight: true, background: BACKGROUNDS.light });
  });

  it('switches to the dark theme from Settings → Appearance', async () => {
    const devaim = await launchDevaim({ settings: { theme: 'light' } });
    after(() => devaim.close());

    await chooseTheme(devaim, 'dark');

    assert.deepEqual(await readAppliedTheme(devaim), { isLight: false, background: BACKGROUNDS.dark });
  });

  it('starts in the chosen theme after a restart, with the window painted in it from its creation', async () => {
    const devaim = await launchDevaim({ settings: { theme: 'system' } });
    after(() => devaim.close());
    const scheme: Scheme = (await devaim.app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors)) ? 'light' : 'dark';
    await chooseTheme(devaim, scheme);

    await devaim.restart();

    assert.deepEqual(
      { ...(await readAppliedTheme(devaim)), firstWindowBackground: await readFirstWindowBackground(devaim.app) },
      { isLight: scheme === 'light', background: BACKGROUNDS[scheme], firstWindowBackground: WINDOW_BACKGROUNDS[scheme] },
    );
  });

  it('repaints a running terminal in the new theme', async () => {
    const devaim = await launchDevaim({ settings: { theme: 'dark' } });
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
    await devaim.page.getByRole('tab', { name: 'Shell' }).click();
    const terminal = await devaim.page
      .getByRole('tabpanel', { name: 'Shell' })
      .getByRole('region', { name: 'Terminal output' })
      .locator('.xterm-scrollable-element')
      .elementHandle();

    await chooseTheme(devaim, 'light');
    await findSidebarProject(devaim, BUG_ISSUE.title).click();

    assert.equal(await terminal?.evaluate((element) => getComputedStyle(element).backgroundColor), BACKGROUNDS.light);
  });

  it('repaints the code blocks of the Markdown editor in the new theme', async () => {
    const devaim = await launchDevaim({ settings: { theme: 'dark' } });
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
    const { worktreePath } = devaim.fetchProject(BUG_ISSUE.number);
    fs.writeFileSync(path.join(worktreePath, '.devaim', 'investigation.md'), '# Notes\n\n```js\nconst limit = 500;\n```\n');
    await devaim.page.getByRole('tab', { name: 'Investigation' }).click();
    const editorLocator = devaim.page.getByRole('tabpanel', { name: 'Investigation' }).getByRole('textbox').first();
    const editor = await editorLocator.elementHandle();
    const codeBlock = editorLocator.locator('.cm-editor').first();
    const darkBackground = await codeBlock.evaluate((element) => getComputedStyle(element).backgroundColor);

    await chooseTheme(devaim, 'light');
    await findSidebarProject(devaim, BUG_ISSUE.title).click();

    const isSameEditor = await editor?.evaluate((element) => element.isConnected);
    const lightBackground = await codeBlock.evaluate((element) => getComputedStyle(element).backgroundColor);
    assert.deepEqual(
      { isSameEditor, darkBackground, lightBackground },
      { isSameEditor: true, darkBackground: ONE_DARK_BACKGROUND, lightBackground: 'rgb(255, 255, 255)' },
    );
  });

  it('shows the code of Changes in the theme chosen for it, whatever the theme of devaim, and after a restart too', async () => {
    const devaim = await launchDevaim({ settings: { theme: 'dark' } });
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
    fs.writeFileSync(path.join(devaim.fetchProject(BUG_ISSUE.number).worktreePath, 'limit.ts'), 'const limit = 500;\n');
    const readCode = async () => {
      await findSidebarProject(devaim, BUG_ISSUE.title).click();
      await devaim.page.getByRole('tab', { name: 'Changes' }).click();
      await devaim.page.getByTitle('limit.ts', { exact: true }).first().click();
      const diff = devaim.page.getByRole('grid');
      const keyword = diff.getByText('const', { exact: true });
      await keyword.waitFor();
      const read = (locator: Locator, name: 'color' | 'backgroundColor' | 'colorScheme') =>
        locator.evaluate((element, property) => getComputedStyle(element)[property], name);
      return {
        background: await read(diff, 'backgroundColor'),
        scheme: await read(diff, 'colorScheme'),
        keyword: await read(keyword, 'color'),
      };
    };

    await openSettingsSection(devaim, devaim.t('settings.appearance.title'));
    await devaim.page.getByRole('radio', { name: 'Solarized Light', exact: true }).click();
    const chosen = await readCode();
    await devaim.restart();
    const restarted = await readCode();
    await openSettingsSection(devaim, devaim.t('settings.appearance.title'));
    const readPlace = () =>
      devaim.page.getByRole('radio', { name: 'Solarized Light', exact: true }).evaluate((item) => {
        const list = item.closest('[role=radiogroup]');
        const [edges, box] = [list?.getBoundingClientRect(), item.getBoundingClientRect()];
        return {
          isInSight: edges !== undefined && box.top >= edges.top && box.bottom <= edges.bottom,
          scrolls: list !== null && list.scrollHeight > list.clientHeight,
        };
      });
    const opened = await readPlace();
    const search = devaim.page.getByRole('searchbox', { name: devaim.t('settings.codeThemes.search') });
    await search.fill('solarized');
    const searching = await readPlace();
    await search.fill('');
    const places = { opened, searching, searched: await readPlace() };
    await devaim.page.getByRole('radio', { name: devaim.t('settings.codeThemes.auto') }).click();

    const solarized = { background: 'rgb(253, 246, 227)', scheme: 'light', keyword: chosen.keyword };
    assert.deepEqual({ chosen, restarted }, { chosen: solarized, restarted: solarized });
    const inSight = { isInSight: true, scrolls: true };
    assert.deepEqual(places, { opened: inSight, searching: { ...inSight, scrolls: false }, searched: inSight });
    assert.notEqual(chosen.keyword, DARK_KEYWORD);
    assert.deepEqual(await readCode(), { background: 'rgb(26, 27, 30)', scheme: 'dark', keyword: DARK_KEYWORD });
  });

  it('keeps the colors that the user gives to a theme, and the themes that the user makes', async (context) => {
    const devaim = await launchDevaim({ settings: { theme: 'dark', codeViewerThemeId: 'nord' } });
    context.after(() => devaim.close());
    const { t } = devaim;
    const click = (key: MessageKey) => devaim.page.getByRole('button', { name: t(key), exact: true }).click();
    const findColor = (key: MessageKey) => devaim.page.getByRole('textbox', { name: t(key), exact: true });
    const findTitle = () => devaim.page.getByRole('heading', { level: 4 });
    const waitForTitle = (words: string) => findTitle().filter({ hasText: words }).waitFor();
    const folder = path.join(devaim.rootPath, 'user-data', 'code-viewer-themes');
    const listFiles = () => fs.readdirSync(folder).sort();

    await openSettingsSection(devaim, t('settings.appearance.title'));
    await findColor('settings.codeThemes.color.background').fill('#000000');
    await click('settings.codeThemes.saveChanges');
    await findTitle().getByText(t('settings.codeThemes.modified'), { exact: true }).waitFor();
    await click('settings.codeThemes.newTheme');
    await devaim.page.getByRole('textbox', { name: t('common.name'), exact: true }).fill('My Midnight');
    await devaim.page.keyboard.press('Enter');
    await waitForTitle('My Midnight');
    const files = listFiles();
    fs.writeFileSync(path.join(folder, 'broken.devaim-codeviewer-theme'), '{');
    await devaim.restart();
    await openSettingsSection(devaim, t('settings.appearance.title'));
    await waitForTitle('My Midnight');
    const restarted = await findColor('settings.codeThemes.color.background').inputValue();
    await answerNextConfirmation(devaim.app, true);
    await click('settings.codeThemes.delete');
    await waitForTitle('Devaim Dark');
    await devaim.page.getByRole('radio', { name: /^Nord/ }).click();
    await waitForTitle('Nord');
    const nord = await findColor('settings.codeThemes.color.background').inputValue();
    await click('settings.codeThemes.reset');
    await findTitle().getByText(t('settings.codeThemes.modified'), { exact: true }).waitFor({ state: 'hidden' });

    assert.deepEqual(
      { files, restarted, nord },
      { files: ['my-midnight.devaim-codeviewer-theme', 'nord.devaim-codeviewer-theme'], restarted: '#000000', nord: '#000000' },
    );
    assert.equal(await findColor('settings.codeThemes.color.background').inputValue(), '#2e3440');
    assert.deepEqual(listFiles(), ['broken.devaim-codeviewer-theme']);
  });

  it('exports a theme to a file, and imports it beside the one that it came from', async (context) => {
    const devaim = await launchDevaim({ settings: { theme: 'dark', codeViewerThemeId: 'nord' } });
    context.after(() => devaim.close());
    const { app, page, t } = devaim;
    const filePath = path.join(devaim.rootPath, 'shared.devaim-codeviewer-theme');
    // The dialogs of the system, which no test can click.
    await app.evaluate(({ dialog }, chosen) => {
      Object.assign(dialog, {
        showSaveDialog: () => Promise.resolve({ canceled: false, filePath: chosen }),
        showOpenDialog: () => Promise.resolve({ canceled: false, filePaths: [chosen] }),
      });
    }, filePath);
    const click = (key: MessageKey) => page.getByRole('button', { name: t(key), exact: true }).click();
    const keyword = page.getByRole('textbox', { name: t('settings.codeThemes.color.keyword'), exact: true });

    await openSettingsSection(devaim, t('settings.appearance.title'));
    await keyword.fill('#ff5c8a');
    await click('settings.codeThemes.export');
    await page.getByText(t('settings.codeThemes.exported', { name: 'Nord', path: filePath })).waitFor();
    await click('settings.codeThemes.import');
    await page.getByRole('heading', { level: 4, name: 'Nord 2' }).waitFor();
    const imported = await keyword.inputValue();
    fs.writeFileSync(filePath, fs.readFileSync(filePath, 'utf8').replace('#ff5c8a', 'pink'));
    await click('settings.codeThemes.import');
    await page
      .getByRole('alert')
      .filter({ hasText: t('errors.codeThemes.notAColor', { place: 'palette.tokens.keyword' }) })
      .waitFor();

    assert.equal(imported, '#ff5c8a');
    assert.deepEqual(fs.readdirSync(path.join(devaim.rootPath, 'user-data', 'code-viewer-themes')), ['nord-2.devaim-codeviewer-theme']);
  });

  // Some dialogs of Linux give a file that is there without a question (electron/electron#56118).
  it('asks before an export replaces a file, on Linux', { skip: process.platform !== 'linux' }, async (context) => {
    const devaim = await launchDevaim({ settings: { theme: 'dark', codeViewerThemeId: 'nord' } });
    context.after(() => devaim.close());
    const { app, page, t } = devaim;
    const filePath = path.join(devaim.rootPath, 'nord.devaim-codeviewer-theme');
    fs.writeFileSync(filePath, 'Mine');
    await app.evaluate(({ dialog }, chosen) => {
      Object.assign(dialog, { showSaveDialog: () => Promise.resolve({ canceled: false, filePath: chosen }) });
    }, filePath);
    const exportButton = page.getByRole('button', { name: t('settings.codeThemes.export'), exact: true });

    await openSettingsSection(devaim, t('settings.appearance.title'));
    await answerNextConfirmation(app, false);
    await exportButton.click();
    await waitUntil(async () => (await countShownConfirmations(app)) === 1);
    await exportButton.and(page.locator(':not([aria-disabled])')).waitFor();
    const kept = fs.readFileSync(filePath, 'utf8');
    await answerNextConfirmation(app, true);
    await exportButton.click();
    await page.getByText(t('settings.codeThemes.exported', { name: 'Nord', path: filePath })).waitFor();

    assert.equal(kept, 'Mine');
    assert.match(fs.readFileSync(filePath, 'utf8'), /"id": "nord"/);
  });

  it('draws the character under the terminal cursor in the background color', async () => {
    const devaim = await launchDevaim({ settings: { theme: 'light' } });
    after(() => devaim.close());
    await stopCursorBlink(devaim);
    await startNewProject(devaim);

    await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
    await devaim.page.getByRole('tab', { name: 'Shell' }).click();

    assert.deepEqual(await readCursorColors(devaim), { block: TEXT_COLORS.light, character: BACKGROUNDS.light });
  });
});

// The theme whose radio is checked under Theme, found by the name of each radio.
async function readThemeChoice(devaim: DevaimSession): Promise<Scheme | 'system' | null> {
  const group = devaim.page.getByRole('group', { name: devaim.t('settings.appearance.theme'), exact: true });
  for (const theme of ['system', 'dark', 'light'] as const) {
    if (await group.getByRole('radio', { name: devaim.t(`settings.appearance.${theme}`), exact: true }).isChecked()) return theme;
  }
  return null;
}

function readAppliedTheme(devaim: DevaimSession) {
  return devaim.page.evaluate(() => ({
    isLight: matchMedia('(prefers-color-scheme: light)').matches,
    background: getComputedStyle(document.body).backgroundColor,
  }));
}

async function stopCursorBlink(devaim: DevaimSession) {
  await devaim.page.addStyleTag({ content: '.xterm-cursor { animation: none !important; }' });
}

// xterm replaces the elements of a row each time it draws it, and an element that left the page has empty colors: the
// cursor is found and read in one step, from the region around it, which stays.
async function readCursorColors(devaim: DevaimSession) {
  const output = devaim.page.getByRole('tabpanel', { name: 'Shell' }).getByRole('region', { name: 'Terminal output' });
  const colors = await devaim.page.waitForFunction(
    (region) => {
      const cursor = region?.querySelector('.xterm-cursor-block');
      if (!cursor) return null;
      const { backgroundColor, color } = getComputedStyle(cursor);
      return { block: backgroundColor, character: color };
    },
    await output.elementHandle(),
  );
  return colors.jsonValue();
}

function countShownConfirmations(app: ElectronApplication): Promise<number> {
  return app.evaluate(() => (globalThis as unknown as { shownConfirmations: unknown[] }).shownConfirmations.length);
}
