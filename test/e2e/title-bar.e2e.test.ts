import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import type { ElectronApplication, Locator } from 'playwright';
import { itParam } from '#test-support/it-param.ts';
import { type DevaimSession, launchDevaim, listWindowButtonColors } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, createProjectFromTitle, startNewProject } from './support/project-steps.ts';
import { chooseTheme } from './support/settings-steps.ts';

const FEATURE_ISSUE_TITLE = 'Bulk archive of board cards';
const LONG_TITLE =
  'Hide the menu bar and the title bar of the window on each desktop of Linux and Windows, and keep every shortcut of the menu';
const SHORTCUT_ROLES = ['copy', 'paste', 'reload', 'toggledevtools', 'zoomin', 'resetzoom'];
const BUTTON_COLORS = {
  dark: { color: '#1e1f2200', symbolColor: '#dfe1e5' },
  light: { color: '#f7f8fa00', symbolColor: '#1f2328' },
};

interface NavigatorWithWindowButtons {
  windowControlsOverlay: { getTitlebarAreaRect(): DOMRect };
}

// On macOS, the traffic lights take the place of the window buttons, and the menu is not in the window.
describe('the title bar', { skip: process.platform === 'darwin' }, () => {
  it('leaves its place to the page, without a menu bar, and keeps the menu that holds the shortcuts', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());

    const menu = await devaim.app.evaluate(({ BrowserWindow, Menu }) => ({
      isBarVisible: BrowserWindow.getAllWindows()[0]?.isMenuBarVisible(),
      roles: Menu.getApplicationMenu()?.items.flatMap(({ submenu }) => submenu?.items.map(({ role }) => role) ?? []) ?? [],
    }));

    const missingRoles = SHORTCUT_ROLES.filter((role) => !menu.roles.some((menuRole) => menuRole?.toLowerCase() === role));
    assert.deepEqual({ isBarVisible: menu.isBarVisible, missingRoles }, { isBarVisible: false, missingRoles: [] });
  });

  itParam('keeps the header of a project clear of the window buttons, ${value} px wide', [1440, 980], async (width) => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openFeatureProject(devaim);

    await resizeWindow(devaim, width);

    assert.deepEqual(await listControlsUnderWindowButtons(devaim), []);
  });

  it('puts the actions of a project below its title in a narrow window only, however long the title is', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromTitle(devaim, { title: LONG_TITLE });
    const title = findProjectTitle(devaim, LONG_TITLE);
    await title.waitFor();

    await resizeWindow(devaim, 1440);
    const isBelowInWideWindow = await isDeleteBelow(devaim, title);
    await resizeWindow(devaim, 980);

    assert.deepEqual(
      { isBelowInWideWindow, isBelowInNarrowWindow: await isDeleteBelow(devaim, title) },
      { isBelowInWideWindow: false, isBelowInNarrowWindow: true },
    );
  });

  it('colors the window buttons like the theme, from the start and once the user chooses another one', async () => {
    const devaim = await launchDevaim({ settings: { theme: 'dark' } });
    after(() => devaim.close());
    const colorsAtStart = await readLastButtonColors(devaim);

    await chooseTheme(devaim, 'light');

    assert.deepEqual(
      { colorsAtStart, laterColors: await readLastButtonColors(devaim) },
      { colorsAtStart: BUTTON_COLORS.dark, laterColors: BUTTON_COLORS.light },
    );
  });

  it('colors the window buttons like the system when its theme changes', async () => {
    const devaim = await launchDevaim({ settings: { theme: 'dark' } });
    after(() => devaim.close());

    await changeSystemTheme(devaim.app, 'light');

    assert.deepEqual(await readLastButtonColors(devaim), BUTTON_COLORS.light);
  });

  it('drags the window by the title of a project, and not by the controls or the branch beside it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());

    await openFeatureProject(devaim);

    const title = findProjectTitle(devaim);
    const controls = title.locator('xpath=ancestor::header').locator('button, select, input, label');
    const controlRegions = await controls.evaluateAll((elements) =>
      elements.map((element) => getComputedStyle(element).getPropertyValue('-webkit-app-region')),
    );
    assert.deepEqual(
      {
        title: await readDragRegion(title),
        branch: await readDragRegion(devaim.page.getByText('dev-103-bulk-archive-board-cards', { exact: true })),
        controls: [...new Set(controlRegions)],
      },
      { title: 'drag', branch: 'no-drag', controls: ['no-drag'] },
    );
  });

  it('stops dragging the window while the notifications show over the header', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openFeatureProject(devaim);
    const title = findProjectTitle(devaim);
    const regionBefore = await readDragRegion(title);

    await devaim.page.getByRole('button', { name: devaim.t('common.notifications') }).click();
    await devaim.page.getByRole('dialog', { name: devaim.t('common.notifications') }).waitFor();
    const regionWhileOpen = await readDragRegion(title);
    await devaim.page.keyboard.press('Escape');

    assert.deepEqual(
      { regionBefore, regionWhileOpen, regionAfter: await readDragRegion(title) },
      { regionBefore: 'drag', regionWhileOpen: 'no-drag', regionAfter: 'drag' },
    );
  });
});

async function openFeatureProject(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE_TITLE, typeLabel: 'domain.projectTypes.feature.label' });
  await findProjectTitle(devaim).waitFor();
}

function findProjectTitle({ page }: DevaimSession, title = FEATURE_ISSUE_TITLE): Locator {
  return page.getByRole('main').getByRole('heading', { name: title, level: 1 }).filter({ visible: true }).first();
}

// The branch and the links are in the row under the title: the actions beside them end that row, those below start another.
async function isDeleteBelow({ page, t }: DevaimSession, title: Locator): Promise<boolean> {
  const branchBox = await title
    .locator('xpath=ancestor::header')
    .getByRole('button', { name: t('projects.workspace.openFolder') })
    .boundingBox();
  const deleteBox = await page
    .getByRole('main')
    .getByRole('button', { name: t('common.delete'), exact: true })
    .filter({ visible: true })
    .boundingBox();
  if (!branchBox || !deleteBox) throw new Error('The header of the project does not show.');
  return deleteBox.y >= branchBox.y + branchBox.height;
}

async function resizeWindow(devaim: DevaimSession, width: number): Promise<void> {
  await devaim.app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setContentSize(size, 900), width);
  await waitForWindowButtons(devaim, width);
}

// The system draws the window buttons at the top of the window, beside the area it leaves to the page. The page learns of
// that area after its new width.
async function waitForWindowButtons({ page }: DevaimSession, width: number): Promise<void> {
  await page.waitForFunction((size) => {
    const { windowControlsOverlay } = navigator as unknown as NavigatorWithWindowButtons;
    const { width: freeWidth } = windowControlsOverlay.getTitlebarAreaRect();
    return window.innerWidth === size && freeWidth > 0 && freeWidth < size;
  }, width);
}

function listControlsUnderWindowButtons(devaim: DevaimSession): Promise<string[]> {
  return findProjectTitle(devaim).evaluate((title) => {
    const { windowControlsOverlay } = navigator as unknown as NavigatorWithWindowButtons;
    const freeArea = windowControlsOverlay.getTitlebarAreaRect();
    const controls = [...(title.closest('header')?.querySelectorAll('button, select, input') ?? [])];
    if (controls.length === 0) throw new Error('The header of the project has no control.');
    return controls
      .filter((control) => {
        const box = control.getBoundingClientRect();
        return box.top < freeArea.bottom && (box.right > freeArea.right || box.left < freeArea.left);
      })
      .map((control) => control.textContent || control.id);
  });
}

async function readLastButtonColors({ app }: DevaimSession): Promise<Electron.TitleBarOverlayOptions | undefined> {
  return (await listWindowButtonColors(app)).at(-1);
}

// Electron tells devaim of a new theme of the system as it does here, without a choice in Settings.
async function changeSystemTheme(app: ElectronApplication, theme: 'dark' | 'light'): Promise<void> {
  await app.evaluate(
    ({ nativeTheme }, themeSource) =>
      new Promise<void>((resolve) => {
        nativeTheme.once('updated', () => resolve());
        nativeTheme.themeSource = themeSource;
      }),
    theme,
  );
}

// What a press on an element does. Playwright presses inside the page, so it cannot drag the window.
function readDragRegion(locator: Locator): Promise<string> {
  return locator.evaluate((element) => getComputedStyle(element).getPropertyValue('-webkit-app-region'));
}
