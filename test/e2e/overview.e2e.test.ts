import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { AGENT_ACTIVITY_FILE, type AgentActivity } from '#shared/agent-activity.ts';
import type { InvokeApi, Project, ProjectChanges } from '#shared/contract';
import { generateIssue } from '#test-support/generators/issue.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { type DevaimSession, launchDevaim, listOpenedUrls } from './support/launch-devaim.ts';
import { findAgentMessage, findSidebarProject, sendToAgent, waitForAgent } from './support/project-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const PULL_REQUESTS_FIXTURE = path.join(import.meta.dirname, '..', 'support', 'fixtures', 'gh', 'pull-requests.json');
const INVESTIGATION = {
  status: 'done',
  confidence: 92,
  rootCause: 'The import skips the seat check.',
  fixes: [{ id: 'check-first', title: 'Check the seats first', summary: 'Before the import.', effort: 'S', risk: 'low' }],
};
const DRI_STATUS = { questions: [{ question: 'Which languages first?', status: 'open' }] };

const FIX = { title: 'CSV invite', type: 'bug', files: { 'investigation-status.json': INVESTIGATION } } as const;
const QUESTIONS = { title: 'Learner reminders', type: 'dri', files: { 'dri-status.json': DRI_STATUS } } as const;
const FAILED = {
  title: 'Webhook retry queue',
  type: 'feature',
  pullRequest: { number: 419, statusCheckRollup: { state: 'FAILURE' } },
} as const;
const APPROVED = { title: 'Bulk unlock', type: 'feature', pullRequest: { number: 412, reviewDecision: 'APPROVED' } } as const;
const QUIET = { title: 'Chart library', type: 'free' } as const;

interface SeededProject {
  title: string;
  type: Project['type'];
  // What its agent wrote in its .devaim folder.
  files?: Record<string, object>;
  // What GitHub says of its branch, over an open pull request that its CI passed.
  pullRequest?: Record<string, unknown> & { number: number };
}

describe('Overview', () => {
  it('shows each project by what the user has to do with it, and counts those that need them in the sidebar', async () => {
    // devaim opens on it the first time.
    const { devaim } = await launchWith([QUIET, FIX, APPROVED, QUESTIONS, FAILED]);

    assert.deepEqual(await waitForGroups(devaim, 'Webhook retry queue'), {
      'Needs your attention 3': [
        'Webhook retry queue | Feature implementation · #105 · PR #419 | CI failed | Review failure',
        'CSV invite | Bug investigation · #102 | Investigation done · 92% confidence | Pick a fix',
        'Learner reminders | DRI project · #104 | 1 open question | Answer',
      ],
      'Ready / In review 2': [
        'Bulk unlock | Feature implementation · #103 · PR #412 | Approved | CI passed | Open PR ↗',
        'Chart library | Free project · #101 | Idle',
      ],
    });
    assert.equal(await readOverviewName(devaim), 'Overview, 3 projects need your attention');
  });

  itParam(
    'opens ${value.project.title} on ${value.tab}, which takes the focus',
    [
      { project: FAILED, action: 'Review failure', tab: 'Changes' },
      { project: FIX, action: 'Pick a fix', tab: 'Dashboard' },
      { project: QUESTIONS, action: 'Answer', tab: 'Dashboard' },
    ],
    async ({ project, action, tab }) => {
      const { devaim } = await launchWith([QUIET, project]);
      const { page } = devaim;
      await openOverview(devaim);

      await page.getByRole('button', { name: `${action}: ${project.title}` }).press('Enter');

      const workspace = page.getByRole('region', { name: project.title });
      const selected = workspace.getByRole('tablist', { name: 'Documents' }).getByRole('tab', { selected: true });
      const isFocused = await waitForFocus(selected);
      assert.deepEqual({ selected: await selected.innerText(), isFocused }, { selected: tab, isFocused: true });
    },
  );

  it('follows an agent while the user is elsewhere, until they have seen the end of its turn', async () => {
    const { devaim } = await launchWith([QUIET, APPROVED]);
    const { page } = devaim;
    const workspace = page.getByRole('region', { name: QUIET.title });
    const seen: unknown[] = [];
    const follow = async (pill: RegExp) => {
      await openOverview(devaim);
      const row = findRow(devaim, QUIET.title);
      await row.getByText(pill).waitFor();
      seen.push([await readRow(row), await readOverviewName(devaim)]);
    };
    // Its agent starts as the project shows.
    await findSidebarProject(devaim, QUIET.title).click();
    await waitForAgent(workspace);

    await sendToAgent(workspace, 'Take your time.');
    await follow(/^Working/);
    await findSidebarProject(devaim, QUIET.title).click();
    await workspace.getByRole('button', { name: 'Stop' }).click();
    await workspace.getByText('You stopped the agent.').waitFor();
    await sendToAgent(workspace, 'Ask for a permission.');
    await workspace.getByRole('button', { name: 'Allow once' }).waitFor();
    await follow(/^Waits for you/);
    // The auto mode answers, and the agent goes on while the user is elsewhere.
    await updateProject(devaim, devaim.fetchProjectByTitle(QUIET.title).id, { isAutoMode: true });
    await follow(/^Agent finished/);
    await page.getByRole('button', { name: `Read the answer: ${QUIET.title}` }).click();
    const isMessageFocused = await waitForFocus(findAgentMessage(workspace));
    await follow(/^Idle/);

    const about = 'Chart library | Free project · #101';
    assert.deepEqual(seen, [
      [`${about} | Working | Open`, 'Overview'],
      [`${about} | Waits for you | Respond`, 'Overview, 1 project needs your attention'],
      [`${about} | Agent finished · just now | Read the answer`, 'Overview, 1 project needs your attention'],
      [`${about} | Idle | just now`, 'Overview'],
    ]);
    assert.equal(isMessageFocused, true);
  });

  it('opens a project from anywhere on its row, and its pull request in the browser', async () => {
    const { devaim } = await launchWith([QUIET, APPROVED]);
    const { page, app } = devaim;
    await openOverview(devaim);

    // The main process refuses the navigation, which Playwright would wait for.
    await page.getByRole('link', { name: `Open PR: ${APPROVED.title}` }).click({ noWaitAfter: true });
    await waitUntil(async () => (await listOpenedUrls(app)).length > 0);
    const stillShown = await page.getByRole('heading', { level: 1, name: 'Overview' }).isVisible();
    // On the pill, which is not in the button of the project.
    await findRow(devaim, APPROVED.title).getByText('Approved').click({ force: true });
    await page.getByRole('heading', { level: 1, name: APPROVED.title }).waitFor();

    assert.deepEqual(
      { opened: await listOpenedUrls(app), stillShown },
      { opened: ['https://github.com/acme/demo/pull/412'], stillShown: true },
    );
  });

  it('is there again after a restart, with the row of each project in sight in a small window', async () => {
    const { devaim } = await launchWith([FIX, APPROVED, QUIET]);
    await openOverview(devaim);

    await devaim.restart();
    await devaim.page.getByRole('heading', { level: 1, name: 'Overview' }).waitFor();
    await devaim.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(980, 700));
    await devaim.page.waitForFunction(() => window.innerWidth === 980);
    const overflows = await devaim.page.getByRole('main').evaluate((main) => {
      const rows = [...main.querySelectorAll('li')];
      return {
        rows: rows.length,
        cut: rows.filter((row) => row.scrollWidth > row.clientWidth).length,
        page: main.scrollWidth > main.clientWidth,
      };
    });

    assert.deepEqual(overflows, { rows: 3, cut: 0, page: false });
  });
});

// devaim with these projects, numbered from 101, on branches that GitHub knows when they have a pull request.
async function launchWith(seeded: readonly SeededProject[]) {
  const home = createTemporaryDirectory();
  const writeFile = (title: string, fileName: string, content: object) => {
    const filePath = path.join(home, title, '.devaim', fileName);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(content));
  };
  const projects = seeded.map(({ title, type, files = {} }, index) => {
    const number = 101 + index;
    for (const [fileName, content] of Object.entries({ 'issue.json': {}, ...files })) writeFile(title, fileName, content);
    return generateProject({
      type,
      issue: generateIssue({ number, title }),
      branch: buildBranch(title),
      worktreePath: path.join(home, title),
      repositoryId: 'default',
    });
  });
  const devaim = await launchDevaim({
    userDataFiles: { 'projects.json': projects },
    environment: { DEVAIM_FAKE_GH_PULL_REQUESTS: writePullRequests(home, seeded) },
  });
  after(() => devaim.close());
  return { devaim, writeFile };
}

const buildBranch = (title: string) => title.toLowerCase().replaceAll(' ', '-');

function writePullRequests(home: string, seeded: readonly SeededProject[]): string {
  const [example] = JSON.parse(fs.readFileSync(PULL_REQUESTS_FIXTURE, 'utf8')) as object[];
  const pullRequests = seeded.flatMap(({ title, pullRequest }) => {
    if (!pullRequest) return [];
    const url = `https://github.com/acme/demo/pull/${String(pullRequest.number)}`;
    return [{ ...example, title, headRefName: buildBranch(title), url, ...pullRequest }];
  });
  const filePath = path.join(home, 'pull-requests.json');
  fs.writeFileSync(filePath, JSON.stringify(pullRequests));
  return filePath;
}

async function openOverview({ page }: DevaimSession): Promise<void> {
  await findOverviewButton(page).click();
  await page.getByRole('heading', { level: 1, name: 'Overview' }).waitFor();
}

function findOverviewButton(page: DevaimSession['page']): Locator {
  return page.getByRole('complementary').getByRole('button', { name: /^Overview/ });
}

async function readOverviewName({ page }: DevaimSession): Promise<string | null> {
  return findOverviewButton(page).getAttribute('aria-label');
}

function findRow({ page }: DevaimSession, title: string): Locator {
  return page.getByRole('main').getByRole('listitem').filter({ hasText: title, visible: true });
}

// The words of each part of a row, apart.
async function readRow(row: Locator): Promise<string> {
  const lines = (await row.innerText()).split('\n').map((line) => line.replaceAll('\u00a0', ' ').trim());
  return lines.filter(Boolean).join(' | ');
}

// The rows of each group, once GitHub told of this project.
async function waitForGroups(devaim: DevaimSession, title: string): Promise<Record<string, string[]>> {
  await findRow(devaim, title).getByText('CI failed').waitFor();
  const groups = await devaim.page.getByRole('region', { name: 'Overview', exact: true }).getByRole('region').all();
  const read = async (group: Locator) => {
    const heading = await group.getByRole('heading').evaluate((element) => element.textContent.trim());
    return [heading, await Promise.all((await group.getByRole('listitem').all()).map(readRow))] as const;
  };
  return Object.fromEntries(await Promise.all(groups.map(read)));
}

// A change that the user makes elsewhere than in the workspace of the project.
async function updateProject({ page }: DevaimSession, projectId: string, changes: ProjectChanges): Promise<void> {
  await page.evaluate(({ id, next }) => (window as unknown as { devaim: InvokeApi }).devaim.updateProject(id, next), {
    id: projectId,
    next: changes,
  });
}
