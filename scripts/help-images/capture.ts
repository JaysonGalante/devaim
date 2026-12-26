import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from 'playwright';
import { type DevaimSession, launchDevaim } from '#e2e-support/launch-devaim.ts';
import {
  createFolder,
  createProjectFromAssignedIssue,
  findSidebarFolder,
  moveToFolder,
  startNewProject,
} from '#e2e-support/project-steps.ts';
import { addCoreSkillInSettings, openSettingsSection } from '#e2e-support/settings-steps.ts';
import { LANGUAGES, type Language } from '#shared/i18n/languages.ts';
import { NEWER_VERSION } from '#test-support/fake-release.ts';
import { createUnmanagedTemporaryDirectory, removeTemporaryDirectory } from '#test-support/temporary.ts';
import { DEMO_CONTENT } from './demo-content.ts';

const IMAGE_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'help', 'images');
const DEMO_CONFLUENCE_URL = 'https://acme.atlassian.net';
const SIDEBAR_MARGIN = 16;
const DEMO_CLAUDE_API_KEY = 'sk-ant-api03-help-images-0123456789';
const CLAUDE_AGENT_SIGN_IN = {
  id: 'claude-agent',
  name: 'Claude Agent',
  connections: [{ type: 'credential', id: 'cred_claude', label: 'Claude Agent', method: 'external' }],
};
const ISSUES = {
  bug: { number: 101, title: 'CSV import ignores the row limit' },
  dri: { number: 102, title: 'Weekly reminders by team lead' },
  feature: { number: 103, title: 'Bulk archive of board cards' },
};

for (const { code } of LANGUAGES) await captureLanguage(code);

async function captureLanguage(language: Language): Promise<void> {
  const demo = DEMO_CONTENT[language];
  const directory = path.join(IMAGE_DIRECTORY, language);
  fs.mkdirSync(directory, { recursive: true });
  const opencodeAccountsDirectory = createUnmanagedTemporaryDirectory('devaim-help-images-');
  const opencodeAccountsPath = path.join(opencodeAccountsDirectory, 'opencode-accounts.json');
  fs.writeFileSync(opencodeAccountsPath, JSON.stringify([CLAUDE_AGENT_SIGN_IN]));
  const devaim = await launchDevaim({
    language,
    claudeCode: 'signed-in',
    environment: { DEVAIM_FAKE_OPENCODE_ACCOUNTS: opencodeAccountsPath },
    settings: { vertexProjectId: 'acme-ai-platform', theme: 'dark' },
    userDataFiles: {
      'scheduled-tasks.json': [
        {
          id: 'monday-release',
          name: demo.scheduledTaskName,
          prompt: demo.scheduledTaskPrompt,
          schedule: { kind: 'weekly', days: [1], time: '12:00' },
          projectId: null,
          model: null,
          variant: null,
          isAutoApproved: false,
          isEnabled: true,
          createdAt: new Date().toISOString(),
          lastScheduledFor: null,
          lastRun: null,
        },
      ],
    },
  });
  const { page, t } = devaim;
  const replacements = [
    { from: `${devaim.services.confluenceUrl}`, to: DEMO_CONFLUENCE_URL },
    { from: devaim.rootPath, to: '~' },
  ];
  // The arrow of a refresh button makes a whole turn, 0.8 s, even for a short read.
  const settle = () => page.waitForTimeout(1000);
  const capture = async (name: string, target: Locator = page.locator('body')) => {
    await settle();
    await replaceTemporaryValues(page, replacements);
    await target.screenshot({ path: path.join(directory, `${name}.png`) });
  };
  const captureSidebar = async (name: string, ...extraTargets: Locator[]) => {
    await settle();
    const boxes = await Promise.all(
      [page.locator('.sidebar-header'), page.locator('.project-list .tree-group').first(), ...extraTargets].map((target) =>
        target.boundingBox(),
      ),
    );
    const presentBoxes = boxes.filter((box) => box !== null);
    const sidebarBox = await page.locator('.sidebar').boundingBox();
    if (!sidebarBox) throw new Error('The sidebar is not visible.');
    const bottom = Math.max(...presentBoxes.map((box) => box.y + box.height)) + SIDEBAR_MARGIN;
    await page.screenshot({
      path: path.join(directory, `${name}.png`),
      clip: {
        x: sidebarBox.x,
        y: sidebarBox.y,
        width: Math.max(sidebarBox.width, ...presentBoxes.map((box) => box.x + box.width - sidebarBox.x + SIDEBAR_MARGIN)),
        height: bottom - sidebarBox.y,
      },
    });
  };

  try {
    await capture('welcome');

    await startNewProject(devaim);
    const dialog = page.getByRole('dialog');
    await dialog
      .getByRole('button', { name: new RegExp(`^${ISSUES.bug.title}`) })
      .first()
      .click();
    await dialog.locator('.issue-preview-title').waitFor();
    await dialog.getByText(t('domain.projectTypes.bug.label'), { exact: true }).click();
    await capture('new-project', dialog);
    await dialog.getByRole('button', { name: t('projects.newProject.create') }).click();
    await dialog.waitFor({ state: 'detached' });

    writeDevaimFile(
      devaim,
      ISSUES.bug.number,
      'investigation-status.json',
      JSON.stringify({ ...demo.investigationStatus, updatedAt: new Date().toISOString() }, null, 2),
    );
    writeDevaimFile(devaim, ISSUES.bug.number, 'investigation.md', demo.investigationMarkdown);
    await page.getByText('82').first().waitFor();
    await capture('bug-dashboard');
    await page
      .locator('.fix')
      .first()
      .getByRole('button', { name: new RegExp(`^${t('bug.dashboard.details')}`) })
      .click();
    await page.getByRole('dialog').locator('.fix-details').waitFor();
    await capture('fix-details', page.getByRole('dialog'));
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: t('notifications.center.unreadLabel', { count: 1 }) }).click();
    const notificationList = page.getByRole('dialog', { name: t('common.notifications') });
    await notificationList.waitFor();
    await capture('notifications', notificationList);
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: t('projects.workspace.investigation') }).click();
    await page.locator('.milkdown').first().waitFor();
    await capture('investigation-editor');

    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, {
      issueTitle: ISSUES.dri.title,
      typeLabel: 'domain.projectTypes.dri.label',
      confluencePageUrl: `${devaim.services.confluenceUrl}/wiki/spaces/P/pages/100`,
    });
    writeDevaimFile(
      devaim,
      ISSUES.dri.number,
      'dri-status.json',
      JSON.stringify({ ...demo.driStatus, updatedAt: new Date().toISOString() }, null, 2),
    );
    await page.getByRole('button', { name: t('dri.confluencePages.syncNow') }).click();
    await page.getByText('Rate limit').first().waitFor();
    await capture('dri-dashboard');
    await page.getByRole('tab', { name: t('projects.workspace.mockups') }).click();
    await page.getByRole('button', { name: /Team list/ }).waitFor();
    await capture('mockups');

    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: ISSUES.feature.title, typeLabel: 'domain.projectTypes.feature.label' });
    writeDevaimFile(devaim, ISSUES.feature.number, 'decisions.md', demo.decisionsMarkdown);
    await page.getByRole('tab', { name: t('projects.workspace.gitTree') }).click();
    await page.getByText('Bulk archive: admin screen').waitFor();
    await capture('git-tree');
    writeDevaimFile(
      devaim,
      ISSUES.feature.number,
      'reviews/functional-review/bulk-archive.png',
      await captureMockup(page, buildBulkArchiveMockup(demo.bulkArchiveMockup)),
    );
    writeDevaimFile(devaim, ISSUES.feature.number, 'reviews/functional-review.md', demo.functionalReviewMarkdown);
    await page.getByRole('tab', { name: t('projects.workspace.review') }).click();
    await page
      .locator('.review-row', { has: page.getByRole('heading', { name: t('domain.reviews.functionalReview.label') }) })
      .getByRole('button', { name: new RegExp(`^${t('review.panel.report')}`) })
      .click();
    await page.locator('.review-viewer img').evaluate((image: HTMLImageElement) => image.decode());
    await page.locator('.review-row').last().scrollIntoViewIfNeeded();
    await capture('review');
    const reviewViewer = page.locator('.review-viewer');
    await reviewViewer.getByRole('button', { name: t('review.report.publish') }).click();
    await capture('review-publish', page.getByRole('dialog'));
    await page
      .getByRole('dialog')
      .getByRole('button', { name: t('review.publish.publish') })
      .click();
    await reviewViewer.getByRole('button', { name: t('review.report.update') }).waitFor();
    await capture('review-published', reviewViewer);

    await startNewProject(devaim);
    await dialog.getByLabel(t('projects.newProject.titleOnly')).check();
    await dialog.getByLabel(t('projects.newProject.projectTitle'), { exact: true }).fill(demo.freeProjectTitle);
    await waitForBranchSuggestion(page);
    await capture('free-project', dialog);
    await dialog.getByRole('button', { name: t('common.cancel') }).click();
    await dialog.waitFor({ state: 'detached' });

    await createFolder(devaim, { name: demo.folders.squad });
    await createFolder(devaim, { name: demo.folders.bugs, parentName: demo.folders.squad });
    await createFolder(devaim, { name: demo.folders.specs, parentName: demo.folders.squad });
    await moveToFolder(devaim, { rowName: ISSUES.bug.title, folderName: demo.folders.bugs });
    await moveToFolder(devaim, { rowName: ISSUES.dri.title, folderName: demo.folders.specs });
    await captureSidebar('folders');
    await findSidebarFolder(devaim, demo.folders.squad).hover();
    await page
      .locator('.tree-row', { has: page.getByText(demo.folders.squad, { exact: true }) })
      .getByRole('button', { name: t('projects.sidebar.actionsLabel', { name: demo.folders.squad }) })
      .click();
    await captureSidebar('folder-menu', page.locator('.menu'));
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: t('common.scheduledTasks') }).click();
    await page.getByText(demo.scheduledTaskName).first().waitFor();
    await capture('scheduled-tasks');

    await page.getByRole('button', { name: t('common.settings'), exact: true }).click();
    await page
      .getByRole('navigation', { name: t('settings.view.navLabel') })
      .getByRole('button', { name: t('common.connectors') })
      .click();
    await page.getByText(t('settings.connectors.recommendedTitle')).waitFor();
    await capture('settings-connectors');
    await page
      .getByRole('navigation', { name: t('settings.view.navLabel') })
      .getByRole('button', { name: t('settings.agents.title') })
      .click();
    await capture('settings-agents');
    await page
      .getByRole('navigation', { name: t('settings.view.navLabel') })
      .getByRole('button', { name: t('settings.providers.title') })
      .click();
    await page.getByRole('button', { name: t('settings.providers.signInWithGoogle') }).click();
    await page.getByRole('article', { name: 'Vertex AI', exact: true }).getByText(t('common.connected'), { exact: true }).waitFor();
    const claudeSubscriptionCard = page.locator('article.card', {
      has: page.getByRole('heading', { name: t('domain.providers.claudeAgent.label'), exact: true }),
    });
    await claudeSubscriptionCard.getByText(t('common.connected'), { exact: true }).waitFor();
    await capture('settings-providers');
    await capture('settings-claude-subscription', claudeSubscriptionCard);
    const claudeApiCard = page.locator('.provider-card', { has: page.getByRole('heading', { name: 'Claude API', exact: true }) });
    await devaim.app.evaluate(({ clipboard }, key) => clipboard.writeText(key), DEMO_CLAUDE_API_KEY);
    await claudeApiCard.getByRole('button', { name: t('settings.providers.pasteKey') }).click();
    await claudeApiCard.getByText(t('domain.providers.connection.apiKey'), { exact: true }).waitFor();
    await devaim.app.evaluate(({ clipboard }) => clipboard.writeText(''));
    await claudeApiCard.getByRole('switch', { name: t('settings.providers.useProvider', { provider: 'Claude API' }) }).click();
    await claudeApiCard.getByText(t('settings.providers.off'), { exact: true }).waitFor();
    await capture('settings-provider-off', claudeApiCard);
    await openSettingsSection(devaim, t('settings.skills.title'));
    await addCoreSkillInSettings(devaim, t('domain.projectTypes.bug.label'), {
      name: 'bug-triage',
      source: 'github',
      repo: 'acme/skills',
      folder: 'skills/bug-triage',
    });
    await page.getByText('acme/skills', { exact: false }).first().waitFor();
    await page.locator('.settings-section .card').first().locator('summary').click();
    await capture('settings-skills', page.locator('.settings-section .card').first());
    await devaim.app.evaluate((_electron, version) => {
      process.env.DEVAIM_FAKE_RELEASE_VERSION = version;
    }, NEWER_VERSION);
    await openSettingsSection(devaim, t('settings.about.title'));
    await page.getByRole('button', { name: t('settings.about.checkNow') }).click();
    await page.getByText(t('settings.about.updateAvailable', { version: NEWER_VERSION })).waitFor();
    await capture('settings-about');
  } finally {
    await devaim.close();
    removeTemporaryDirectory(opencodeAccountsDirectory);
  }
}

async function replaceTemporaryValues(page: Page, replacements: Array<{ from: string; to: string }>): Promise<void> {
  await page.evaluate((pairs) => {
    const replaceAll = (value: string) => pairs.reduce((text, { from, to }) => text.split(from).join(to), value);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) node.nodeValue = replaceAll(node.nodeValue ?? '');
    for (const input of document.querySelectorAll('input')) input.value = replaceAll(input.value);
  }, replacements);
}

function writeDevaimFile(devaim: DevaimSession, issueNumber: number, fileName: string, content: string | Buffer): void {
  const filePath = path.join(devaim.fetchProject(issueNumber).worktreePath, '.devaim', fileName);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

async function captureMockup(page: Page, html: string): Promise<Buffer> {
  await page.evaluate((markup) => document.body.insertAdjacentHTML('beforeend', markup), html);
  const mockup = page.locator('#help-mockup');
  const image = await mockup.screenshot();
  await mockup.evaluate((element) => element.remove());
  return image;
}

function buildBulkArchiveMockup({ title, steps, button }: { title: string; steps: string[]; button: string }): string {
  const rows = steps.map(
    (step) =>
      `<label style="display:flex;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid #e5e7eb"><input type="checkbox" checked>${step}</label>`,
  );
  return [
    '<div id="help-mockup" style="position:fixed;top:0;left:0;z-index:9999;width:460px;padding:24px;background:#fff;color:#1f2328;font:15px system-ui">',
    `<div style="margin-bottom:8px;font-size:18px;font-weight:600">${title}</div>`,
    ...rows,
    `<button style="margin-top:18px;padding:10px 16px;border:0;border-radius:6px;background:#1d4ed8;color:#fff;font:inherit">${button}</button>`,
    '</div>',
  ].join('');
}

async function waitForBranchSuggestion(page: Page): Promise<void> {
  await page.waitForFunction(() => (document.querySelector<HTMLInputElement>('#project-branch')?.value ?? '') !== '');
}
