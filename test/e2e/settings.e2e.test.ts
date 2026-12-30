import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import type { MessageKey } from '#shared/i18n/text.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { countMainProcessCalls } from './support/main-process-calls.ts';
import { nameWork, startNewProject } from './support/project-steps.ts';
import { openSettingsSection, showSettingsSection } from './support/settings-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

describe('Settings', () => {
  it('opens on its first section (Models → Model providers), then on the last one shown, also after another view and after a restart', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openView(devaim, 'common.settings');
    await findHeading(devaim, 'Model providers').waitFor();
    const first = await readCurrentSections(devaim);

    await showSettingsSection(devaim, 'Notifications');
    await findHeading(devaim, 'Notifications').waitFor();
    await openView(devaim, 'app.help.title');
    const isHiddenByHelp = await findNavigation(devaim).isHidden();
    await openView(devaim, 'common.settings');
    await findHeading(devaim, 'Notifications').waitFor();
    const afterHelp = await readCurrentSections(devaim);
    await devaim.restart();
    await findHeading(devaim, 'Notifications').waitFor();

    assert.deepEqual(
      { first, isHiddenByHelp, afterHelp, afterRestart: await readCurrentSections(devaim) },
      { first: ['Models'], isHiddenByHelp: true, afterHelp: ['Notifications'], afterRestart: ['Notifications'] },
    );
  });

  it('shows one section at a time, and keeps what the user left in the others', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Repositories');
    await devaim.page.getByRole('button', { name: 'Add repository', exact: true }).click();
    const setupCommand = devaim.page.getByLabel('Setup command', { exact: true });
    await setupCommand.fill('npm ci');

    await showSettingsSection(devaim, 'Appearance');
    await findHeading(devaim, 'Appearance').waitFor();
    const headings = await devaim.page.getByRole('main').getByRole('heading', { level: 2 }).allTextContents();
    await showSettingsSection(devaim, 'Repositories');

    assert.deepEqual({ headings, setupCommand: await setupCommand.inputValue() }, { headings: ['Appearance'], setupCommand: 'npm ci' });
  });

  it('reads the data of a section again once each time it shows: with Settings, from the navigation, and when chosen again', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'History');
    await findHeading(devaim, 'History').waitFor();
    const countReads = await countMainProcessCalls(devaim.app, 'listSessionHistory');
    const reads: number[] = [];
    const recordReads = async () => {
      await waitUntil(async () => (await countReads()) > (reads.at(-1) ?? 0));
      reads.push(await countReads());
    };

    await showSettingsSection(devaim, 'History');
    await recordReads();
    await openView(devaim, 'app.help.title');
    await openView(devaim, 'common.settings');
    await recordReads();
    await openView(devaim, 'common.settings');
    await recordReads();
    await showSettingsSection(devaim, 'Appearance');
    await showSettingsSection(devaim, 'History');
    await recordReads();
    await showSettingsSection(devaim, 'Appearance');
    await findHeading(devaim, 'Appearance').waitFor();

    assert.deepEqual({ reads, total: await countReads() }, { reads: [1, 2, 3, 4], total: 4 });
  });

  it('starts a section from the top, and keeps its place while another view shows', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await devaim.page.setViewportSize({ width: 1280, height: 400 });
    await openSettingsSection(devaim, 'Model providers');
    const title = findHeading(devaim, 'Model providers');
    await devaim.page.getByRole('heading', { name: 'GitHub Copilot', exact: true }).scrollIntoViewIfNeeded();

    await openView(devaim, 'app.help.title');
    await openView(devaim, 'common.settings');
    await title.waitFor({ state: 'attached' });
    const isTitleInView = await isInView(title);
    await showSettingsSection(devaim, 'Skills');
    await findHeading(devaim, 'Skills').waitFor();

    assert.deepEqual(
      { isTitleInView, isNextTitleInView: await isInView(findHeading(devaim, 'Skills')) },
      { isTitleInView: false, isNextTitleInView: true },
    );
  });

  it('shows Accounts from the link of Claude Code (via OpenCode), with the focus on Accounts & Import in the navigation', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Model providers');

    await devaim.page.getByRole('button', { name: devaim.t('settings.claudeSubscription.logOutInAccounts'), exact: true }).click();

    await findHeading(devaim, 'Accounts').waitFor();
    assert.deepEqual(
      { current: await readCurrentSections(devaim), isFocused: await waitForFocus(findSection(devaim, 'Accounts & Import')) },
      { current: ['Accounts & Import'], isFocused: true },
    );
  });

  it('switches between in-page sub-tabs and remembers the last sub-tab of a group', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Local models');
    await findHeading(devaim, 'Local models').waitFor();

    await showSettingsSection(devaim, 'Appearance');
    await findHeading(devaim, 'Appearance').waitFor();
    await findSection(devaim, 'Models').click();
    await findHeading(devaim, 'Local models').waitFor();

    assert.deepEqual(await readCurrentSections(devaim), ['Models']);
  });

  // Settings opens for the first time: its navigation is drawn after the dialog asked for it.
  it('shows Repositories from the new project dialog when no repository matches the issue, with the focus on its name in the navigation', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openRepositoriesFromNewProject(devaim);
    const firstTime = { current: await readCurrentSections(devaim), isFocused: await waitForFocus(findSection(devaim, 'Repositories')) };
    await showSettingsSection(devaim, 'About');

    await openRepositoriesFromNewProject(devaim);

    assert.deepEqual(
      {
        firstTime,
        secondTime: { current: await readCurrentSections(devaim), isFocused: await waitForFocus(findSection(devaim, 'Repositories')) },
      },
      { firstTime: { current: ['Repositories'], isFocused: true }, secondTime: { current: ['Repositories'], isFocused: true } },
    );
  });
});

async function openView(devaim: DevaimSession, label: MessageKey): Promise<void> {
  await devaim.page
    .getByRole('complementary')
    .getByRole('button', { name: devaim.t(label), exact: true })
    .click();
}

// Asks for a project from an issue of a repository that Settings does not hold, then follows the link that adds it.
async function openRepositoriesFromNewProject(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  await nameWork(devaim, 'https://github.com/acme/elsewhere/issues/101');
  await devaim.page
    .getByRole('dialog')
    .getByRole('button', { name: devaim.t('projects.newProject.openRepositoriesSettings'), exact: true })
    .click();
  await findHeading(devaim, 'Repositories').waitFor();
}

function findNavigation(devaim: DevaimSession): Locator {
  return devaim.page.getByRole('navigation', { name: devaim.t('settings.view.navLabel') });
}

function findSection(devaim: DevaimSession, name: string): Locator {
  return findNavigation(devaim).getByRole('button', { name, exact: true });
}

function readCurrentSections(devaim: DevaimSession): Promise<string[]> {
  return findNavigation(devaim)
    .getByRole('button')
    .and(devaim.page.locator('[aria-current="page"]'))
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label') ?? button.textContent ?? ''));
}

function findHeading(devaim: DevaimSession, name: string): Locator {
  return devaim.page.getByRole('main').getByRole('heading', { name, exact: true, level: 2 });
}

function isInView(element: Locator): Promise<boolean> {
  return element.evaluate(
    (target) =>
      new Promise<boolean>((resolve) => {
        const observer = new IntersectionObserver((entries) => {
          observer.disconnect();
          resolve(entries.some((entry) => entry.isIntersecting));
        });
        observer.observe(target);
      }),
  );
}
