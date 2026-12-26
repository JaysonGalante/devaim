import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { InvokeApi } from '#shared/contract';
import { runGit } from '#test-support/temporary.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import {
  chooseProjectType,
  confirmNewProject,
  createProjectFromAssignedIssue,
  createProjectFromTitle,
  findSidebarProject,
  nameWork,
  startNewProject,
} from './support/project-steps.ts';

const SETUP_PROJECT_TITLE = 'Spike on the setup';
const SETUP_STARTED_OUTPUT = 'setup started';
const RUNNING_SETUP_COMMAND = `printf '${SETUP_STARTED_OUTPUT}\\n'; sleep 60`;

describe('projects', () => {
  it('creates a bug investigation from an issue assigned to the user, in its own worktree', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);

    await createProjectFromAssignedIssue(devaim, {
      issueTitle: 'CSV import ignores the row limit',
      typeLabel: 'domain.projectTypes.bug.label',
    });

    await findSidebarProject(devaim, 'CSV import ignores the row limit').waitFor();
    await devaim.page.getByRole('tab', { name: 'Dashboard' }).waitFor();
    assert.match(runGit(devaim.repoPath, 'worktree', 'list'), /dev-101-fix-csv-import/);
  });

  it('shows the pull request stack of a feature', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, {
      issueTitle: 'Bulk archive of board cards',
      typeLabel: 'domain.projectTypes.feature.label',
    });

    await devaim.page.getByRole('tab', { name: 'Git tree' }).click();

    await devaim.page.getByText('Bulk archive: admin screen').waitFor();
  });

  it('creates a free project from an assigned issue, with the issue, changes and git tree tabs', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);

    await createProjectFromAssignedIssue(devaim, {
      issueTitle: 'Bulk archive of board cards',
      typeLabel: 'domain.projectTypes.free.label',
    });

    await findSidebarProject(devaim, 'Bulk archive of board cards').waitFor();
    assert.deepEqual(await readDocumentTabs(devaim), ['Issue', 'Changes', 'Git tree']);
    assert.match(runGit(devaim.repoPath, 'worktree', 'list'), /dev-103-bulk-archive-board-cards/);
  });

  it('creates a free project from a title only, with no issue to open', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);

    await createProjectFromTitle(devaim, { title: 'Spike on the cache layer' });

    assert.deepEqual(await readDocumentTabs(devaim), ['Changes', 'Git tree']);
    const workspace = devaim.page.getByRole('region', { name: 'Spike on the cache layer' });
    await workspace.getByText('No issue', { exact: true }).waitFor();
    assert.equal(await workspace.getByRole('button', { name: /No issue/ }).count(), 0);
    const { worktreePath } = devaim.fetchProjectByTitle('Spike on the cache layer');
    const brief = fs.readFileSync(path.join(worktreePath, '.devaim', 'brief.md'), 'utf8');
    assert.doesNotMatch(brief, /^Issue:/m);
    assert.match(brief, /ask me what I want/);
  });

  it('renames the project when Refresh from source finds its card renamed, and keeps its branch', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const { page, t } = devaim;
    await startNewProject(devaim);
    await nameWork(devaim, 'https://trello.com/c/Rem1');
    await chooseProjectType(devaim, { workTitle: 'Weekly reminders by team lead', typeLabel: 'domain.projectTypes.feature.label' });
    await confirmNewProject(devaim);
    const card = devaim.services.trelloCards.get('Rem1');
    assert.ok(card);
    card.name = 'Weekly reminders sent by their team lead';

    await page.getByRole('button', { name: t('projects.workspace.refreshIssue') }).click();

    await page.getByRole('region', { name: 'Weekly reminders sent by their team lead' }).waitFor();
    await findSidebarProject(devaim, 'Weekly reminders sent by their team lead').waitFor();
    const project = devaim.fetchProjectByTitle('Weekly reminders sent by their team lead');
    assert.deepEqual(
      {
        oldTitleInSidebar: await findSidebarProject(devaim, 'Weekly reminders by team lead').count(),
        branch: project.branch,
        briefTitle: /^Title: (.*)$/m.exec(fs.readFileSync(path.join(project.worktreePath, '.devaim', 'brief.md'), 'utf8'))?.[1],
      },
      { oldTitleInSidebar: 0, branch: 'dev-weekly-reminders-team-lead', briefTitle: 'Weekly reminders sent by their team lead' },
    );
  });

  it('runs the setup again at the next start when devaim quits during it, with the project neither ready nor failed', async () => {
    const devaim = await launchDevaim({ settings: { setupCommand: RUNNING_SETUP_COMMAND } });
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromTitle(devaim, { title: SETUP_PROJECT_TITLE });
    await findSetupOutput(devaim).waitFor();

    const { hasQuitInTime } = await devaim.restart();

    assert.deepEqual(
      {
        hasQuitInTime,
        status: devaim.fetchProjectByTitle(SETUP_PROJECT_TITLE).status,
        notificationTitles: await listNotificationTitles(devaim),
      },
      { hasQuitInTime: true, status: 'setting-up', notificationTitles: [] },
    );
    await findSetupOutput(devaim).waitFor();
  });
});

async function readDocumentTabs({ page }: DevaimSession): Promise<string[]> {
  const tabList = page.getByRole('tablist', { name: 'Documents' });
  await tabList.getByRole('tab', { name: 'Git tree' }).waitFor();
  return tabList.getByRole('tab').allInnerTexts();
}

function findSetupOutput({ page }: DevaimSession) {
  return page.getByRole('tabpanel', { name: 'Setup' }).getByRole('region', { name: 'Terminal output' }).getByText(SETUP_STARTED_OUTPUT);
}

function listNotificationTitles({ page }: DevaimSession): Promise<string[]> {
  return page.evaluate(async () => {
    const notifications = await (window as unknown as { devaim: InvokeApi }).devaim.listNotifications();
    return notifications.map(({ title }) => title.key);
  });
}
