import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { LANGUAGES } from '#shared/i18n/languages.ts';
import type { MessageKey } from '#shared/i18n/text.ts';
import { itParam } from '#test-support/it-param.ts';
import { type DevaimSession, launchDevaim, listOpenedPaths, listOpenedUrls } from './support/launch-devaim.ts';
import { openSettingsSection } from './support/settings-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

// The name of each page, in the order of the navigation.
const PAGES: MessageKey[] = [
  'app.help.gettingStarted',
  'app.help.projects',
  'overview.screen.title',
  'app.help.bugInvestigation',
  'app.help.driProject',
  'app.help.featureImplementation',
  'app.help.freeProject',
  'quickPrompts.section',
  'common.scheduledTasks',
  'common.notifications',
  'common.settings',
  'app.help.troubleshooting',
];
// Lower than any page of the help, however short it gets: these tests scroll it.
const LOW_WINDOW = { width: 1280, height: 400 };

describe('Help', () => {
  itParam('shows each page in ${value.label}, with all its images', LANGUAGES, async ({ code }) => {
    const devaim = await launchDevaim({ language: code });
    after(() => devaim.close());
    await openView(devaim, 'app.help.title');

    const titles: string[][] = [];
    const images: Array<{ url: string; isLoaded: boolean }> = [];
    for (const name of PAGES) {
      await findPageName(devaim, name).click();
      const page = findPage(devaim, name);
      titles.push(await page.getByRole('heading', { level: 1 }).allTextContents());
      images.push(...(await loadImages(page)));
    }

    assert.deepEqual(
      {
        names: await findNavigation(devaim).getByRole('button').allTextContents(),
        titles,
        hasImages: images.length > 0,
        imagesNotLoaded: images.filter(({ isLoaded }) => !isLoaded).map(({ url }) => url),
      },
      { names: PAGES.map((name) => devaim.t(name)), titles: PAGES.map((name) => [devaim.t(name)]), hasImages: true, imagesNotLoaded: [] },
    );
  });

  it('opens on its first page, then on the last one shown, also after another view and after a restart', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openView(devaim, 'app.help.title');
    const first = await readCurrentPages(devaim);

    await findPageName(devaim, 'common.notifications').click();
    await openSettingsSection(devaim, devaim.t('settings.appearance.title'));
    const isHiddenBySettings = await findNavigation(devaim).isHidden();
    await openView(devaim, 'app.help.title');
    const afterSettings = await readCurrentPages(devaim);
    await devaim.restart();
    await findPage(devaim, 'common.notifications').waitFor();

    assert.deepEqual(
      { first, isHiddenBySettings, afterSettings, afterRestart: await readCurrentPages(devaim) },
      { first: ['Getting started'], isHiddenBySettings: true, afterSettings: ['Notifications'], afterRestart: ['Notifications'] },
    );
  });

  it('opens on the page that an earlier version of devaim kept', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await devaim.page.evaluate(() => localStorage.setItem('helpPage', 'dri-project'));
    await devaim.page.reload();

    await openView(devaim, 'app.help.title');

    assert.deepEqual(await readCurrentPages(devaim), ['DRI project']);
  });

  it('lets the keyboard choose a page, which keeps the focus on its name, then reach the page and scroll it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await devaim.page.setViewportSize(LOW_WINDOW);
    await openView(devaim, 'app.help.title');
    const lastName = findPageName(devaim, 'app.help.troubleshooting');
    const page = findPage(devaim, 'app.help.troubleshooting');

    await lastName.press('Enter');
    await page.waitFor();
    const isNameFocused = await waitForFocus(lastName);
    await devaim.page.keyboard.press('Tab');
    const isPageFocused = await waitForFocus(page);
    await devaim.page.keyboard.press('PageDown');
    await waitUntil(async () => (await readScroll(page)) > 0);

    assert.deepEqual(
      { isNameFocused, isPageFocused, isScrolled: (await readScroll(page)) > 0 },
      { isNameFocused: true, isPageFocused: true, isScrolled: true },
    );
  });

  it('starts a page from the top, and keeps its place while another view shows', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await devaim.page.setViewportSize(LOW_WINDOW);
    await openView(devaim, 'app.help.title');
    const firstPage = findPage(devaim, 'app.help.gettingStarted');
    // An image that loads later would move the text, and the place with it.
    await loadImages(firstPage);
    await firstPage.evaluate((element) => element.scrollTo({ top: 200 }));
    const place = await readScroll(firstPage);

    await openView(devaim, 'common.settings');
    await openView(devaim, 'app.help.title');
    const placeAfterSettings = await readScroll(firstPage);
    await findPageName(devaim, 'common.settings').click();

    assert.deepEqual(
      { isScrolled: place > 0, placeAfterSettings, nextPage: await readScroll(findPage(devaim, 'common.settings')) },
      { isScrolled: true, placeAfterSettings: place, nextPage: 0 },
    );
  });

  it('opens a web link of a page in the browser, and stays on the page', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openView(devaim, 'app.help.title');
    const page = findPage(devaim, 'app.help.gettingStarted');

    await page.getByRole('link', { name: 'latest release', exact: true }).first().click();
    await waitUntil(async () => (await listOpenedUrls(devaim.app)).length > 0);

    assert.deepEqual(
      { opened: await listOpenedUrls(devaim.app), isPageShown: await page.isVisible() },
      { opened: ['https://github.com/JaysonGalante/devaim/releases/latest'], isPageShown: true },
    );
  });

  it('opens the folder of the log, or says that devaim could not write it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const logFolder = path.join(devaim.rootPath, 'user-data', 'logs');
    await openView(devaim, 'app.help.title');
    const button = devaim.page.getByRole('button', { name: devaim.t('app.help.openLogFolder'), exact: true });

    await button.click();
    await waitUntil(async () => (await listOpenedPaths(devaim.app)).length > 0);
    fs.rmSync(logFolder, { recursive: true });
    await button.click();
    await devaim.page
      .getByRole('alert')
      .filter({ hasText: devaim.t('errors.log.folderGone', { folder: logFolder }) })
      .waitFor();

    assert.deepEqual(await listOpenedPaths(devaim.app), [logFolder]);
  });
});

async function openView(devaim: DevaimSession, label: MessageKey): Promise<void> {
  await devaim.page
    .getByRole('complementary')
    .getByRole('button', { name: devaim.t(label), exact: true })
    .click();
}

function findNavigation(devaim: DevaimSession): Locator {
  return devaim.page.getByRole('navigation', { name: devaim.t('app.help.navLabel') });
}

function findPageName(devaim: DevaimSession, name: MessageKey): Locator {
  return findNavigation(devaim).getByRole('button', { name: devaim.t(name), exact: true });
}

// The page shown: the part of the view that scrolls, a region named after it.
function findPage(devaim: DevaimSession, name: MessageKey): Locator {
  return devaim.page.getByRole('region', { name: devaim.t(name), exact: true });
}

function readCurrentPages(devaim: DevaimSession): Promise<string[]> {
  return findNavigation(devaim).getByRole('button').and(devaim.page.locator('[aria-current="page"]')).allTextContents();
}

function readScroll(page: Locator): Promise<number> {
  return page.evaluate((element) => element.scrollTop);
}

// The images of the page shown, once each has loaded or failed: decode() waits for an image, and fails when the window
// cannot read it. The pages shown before stay in the region, hidden.
async function loadImages(page: Locator): Promise<Array<{ url: string; isLoaded: boolean }>> {
  const images = await page.getByRole('article').filter({ visible: true }).locator('img').all();
  return Promise.all(
    images.map((image) =>
      image.evaluate(async (element) => {
        const { src } = element as HTMLImageElement;
        const isLoaded = await (element as HTMLImageElement).decode().then(
          () => true,
          () => false,
        );
        return { url: src, isLoaded };
      }),
    ),
  );
}
