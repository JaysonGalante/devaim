import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { itParam } from '#test-support/it-param.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { answerMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';

const DRI_ISSUE = { number: 102, title: 'Weekly reminders by team lead' };
const LONG_LIST_LENGTH = 30;
const MAXIMUM_TAB_PRESSES = 30;
const SCROLL_TIMEOUT_MS = 5000;
const KEPT_SCROLL_TOP = 200;
const LONG_LINK =
  'https://example.atlassian.net/wiki/spaces/PRODUCT/pages/1234567890/Weekly+reminders+by+team+lead?focusedCommentId=1234567890';
const SUMMARY = 'Remind the members through their team lead.';
const STATUS = {
  summary: SUMMARY,
  specs: [
    { title: 'Who can send a reminder', status: 'filled', source: 'Rights' },
    { title: 'Reminder email', status: 'partial', source: '' },
    { title: 'Rate limit', status: 'missing', source: 'Product brief' },
  ],
  questions: [
    { question: 'How many reminders a week?', owner: 'Product', status: 'open', answer: '' },
    { question: 'Can a deputy send one?', owner: 'Legal', status: 'answered', answer: 'Yes, as a team lead.' },
  ],
};

describe('DRI dashboard', () => {
  it('shows the summary, the state of each spec and the questions, over the Confluence pages', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());

    await openDriDashboard(devaim, STATUS);

    const dashboard = findDashboard(devaim);
    await dashboard.getByText('Answered (1)').click();
    assert.deepEqual(
      {
        titles: await listTexts(dashboard.getByRole('heading')),
        specs: await listLines(findScrollBox(devaim, 'Specs')),
        questions: await listLines(findScrollBox(devaim, 'Questions left to answer')),
      },
      {
        titles: ['Feature summary', 'Specs 1/3 filled', 'Questions left to answer 1', 'Confluence pages'],
        specs: ['✓ Who can send a reminder Rights', '◐ Reminder email', '○ Rate limit Product brief'],
        questions: ['? How many reminders a week? Ask Product', '✓ Can a deputy send one? Yes, as a team lead.'],
      },
    );
  });

  it('keeps the last valid version while the agent writes the status file, and says so', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openDriDashboard(devaim, STATUS);
    const dashboard = findDashboard(devaim);
    const note = dashboard.getByText('The agent is writing the status file. The dashboard shows the last valid version.');

    writeStatusFile(devaim, '{ "summary": ');
    await note.waitFor();
    const whileWritten = await dashboard.getByText(SUMMARY).isVisible();
    writeDriStatus(devaim, { ...STATUS, summary: 'Remind the members and their team lead.' });
    await dashboard.getByText('Remind the members and their team lead.').waitFor();

    assert.deepEqual({ whileWritten, isNoteLeft: await note.isVisible() }, { whileWritten: true, isNoteLeft: false });
  });

  it('keeps the answered questions open, their focus and the selected text when the agent writes', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openDriDashboard(devaim, STATUS);
    const dashboard = findDashboard(devaim);
    await dashboard.getByText('Answered (1)').click();
    await dashboard.getByText('Rate limit').selectText();

    writeDriStatus(devaim, {
      ...STATUS,
      specs: [{ title: 'Late members', status: 'missing', source: '' }, ...STATUS.specs],
      questions: STATUS.questions.map((question) => ({ ...question, status: 'answered', answer: 'Yes, as a team lead.' })),
    });

    await dashboard.getByText('Answered (2)').waitFor();
    assert.deepEqual(
      {
        questions: await listLines(findScrollBox(devaim, 'Questions left to answer')),
        isFocusKept: await dashboard.getByText('Answered (2)').evaluate((summary) => summary === document.activeElement),
        selected: await devaim.page.evaluate(() => getSelection()?.toString()),
      },
      {
        questions: ['✓ How many reminders a week? Yes, as a team lead.', '✓ Can a deputy send one? Yes, as a team lead.'],
        isFocusKept: true,
        selected: 'Rate limit',
      },
    );
  });

  it('says why it cannot read the status file, and keeps what it last read', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openDriDashboard(devaim, STATUS);
    const dashboard = findDashboard(devaim);
    await devaim.page.getByRole('tab', { name: 'Changes' }).click();
    await answerMainProcessCalls(devaim.app, 'readDevaimFile', [{ error: 'EACCES: permission denied' }]);

    await devaim.page.getByRole('tab', { name: 'Dashboard' }).click();

    await dashboard.getByRole('alert').getByText('EACCES: permission denied').waitFor();
    assert.equal(await dashboard.getByText(SUMMARY).isVisible(), true);
  });

  it('shows the whole of a long link in its card', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());

    await openDriDashboard(devaim, {
      summary: `${SUMMARY} ${LONG_LINK}`,
      specs: [{ title: 'Rate limit', status: 'filled', source: LONG_LINK }],
      questions: [{ question: LONG_LINK, owner: LONG_LINK, status: 'open', answer: '' }],
    });

    const isCutOff = (element: Locator) => element.evaluate(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth);
    assert.deepEqual(
      {
        summary: await isCutOff(findDashboard(devaim).getByText(SUMMARY)),
        specs: await isCutOff(findScrollBox(devaim, 'Specs')),
        questions: await isCutOff(findScrollBox(devaim, 'Questions left to answer')),
      },
      { summary: false, specs: false, questions: false },
    );
  });

  it('scrolls a long Specs list inside its box, and keeps the rest of the dashboard in place', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openDriDashboard(devaim, { specs: generateSpecs(LONG_LIST_LENGTH) });
    const summaryTop = await readTop(devaim.page.getByRole('heading', { name: 'Feature summary' }));

    await findScrollBox(devaim, 'Specs').hover();
    await devaim.page.mouse.wheel(0, 300);

    await waitForWheelScroll(devaim);
    const layout = {
      box: await readBoxSize(findScrollBox(devaim, 'Specs')),
      isBoxScrolled: await findScrollBox(devaim, 'Specs').evaluate((box) => box.scrollTop > 0),
      dashboardScrollTop: await devaim.page.getByRole('tabpanel', { name: 'Dashboard' }).evaluate((dashboard) => dashboard.scrollTop),
      summaryTop: await readTop(devaim.page.getByRole('heading', { name: 'Feature summary' })),
    };
    assert.deepEqual(layout, {
      box: { height: await computeMaximumHeight(devaim), isScrollable: true },
      isBoxScrolled: true,
      dashboardScrollTop: 0,
      summaryTop,
    });
  });

  it('scrolls the answered questions in the same box as the questions left to answer', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openDriDashboard(devaim, { questions: [...generateQuestions(3, 'open'), ...generateQuestions(LONG_LIST_LENGTH, 'answered')] });

    await devaim.page.getByText(`Answered (${LONG_LIST_LENGTH})`).click();

    assert.deepEqual(await readBoxSize(findScrollBox(devaim, 'Questions left to answer')), {
      height: await computeMaximumHeight(devaim),
      isScrollable: true,
    });
  });

  it('keeps the natural height of a short list, without a scroll bar', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openDriDashboard(devaim, { specs: generateSpecs(2) });

    const box = await findScrollBox(devaim, 'Specs').evaluate((element) => ({
      isScrollable: element.scrollHeight > element.clientHeight,
      hasEmptySpace: element.clientHeight > element.scrollHeight,
    }));
    assert.deepEqual(box, { isScrollable: false, hasEmptySpace: false });
  });

  itParam(
    'reaches the ${value.title} box with Tab, by the name of its heading, and scrolls it with ${value.key}',
    [
      { title: 'Specs', name: `Specs ${LONG_LIST_LENGTH}/${LONG_LIST_LENGTH} filled`, key: 'PageDown' },
      { title: 'Questions left to answer', name: `Questions left to answer ${LONG_LIST_LENGTH}`, key: 'ArrowDown' },
    ],
    async ({ name, key }) => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await openDriDashboard(devaim, { specs: generateSpecs(LONG_LIST_LENGTH), questions: generateQuestions(LONG_LIST_LENGTH, 'open') });
      const box = devaim.page.getByRole('region', { name });
      await tabTo(devaim, box);

      await devaim.page.keyboard.press(key);

      const isScrolled = await devaim.page
        .waitForFunction((element) => element.scrollTop > 0, await box.elementHandle(), { timeout: SCROLL_TIMEOUT_MS })
        .then(() => true)
        .catch(() => false);
      assert.equal(isScrolled, true);
    },
  );

  itParam('rings the focused box inside its edges in the ${value} theme', ['light', 'dark'], async (theme) => {
    const devaim = await launchDevaim({ settings: { theme } });
    after(() => devaim.close());
    await openDriDashboard(devaim, { specs: generateSpecs(LONG_LIST_LENGTH) });

    await tabTo(devaim, findScrollBox(devaim, 'Specs'));

    const ring = await findScrollBox(devaim, 'Specs').evaluate((box) => {
      const style = getComputedStyle(box);
      const focusColor = getComputedStyle(document.documentElement).getPropertyValue('--focus-ring-color').trim();
      const probe = document.body.appendChild(Object.assign(document.createElement('span'), { style: `color: ${focusColor}` }));
      const ringColor = getComputedStyle(probe).color;
      probe.remove();
      return { style: style.outlineStyle, offset: style.outlineOffset, isFocusColor: style.outlineColor === ringColor };
    });
    assert.deepEqual(ring, { style: 'solid', offset: '-2px', isFocusColor: true });
  });

  it('keeps the focus and the scroll position of a box when the agent rewrites the status', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openDriDashboard(devaim, { specs: generateSpecs(LONG_LIST_LENGTH) });
    await tabTo(devaim, findScrollBox(devaim, 'Specs'));
    await findScrollBox(devaim, 'Specs').evaluate((box, top) => box.scrollTo({ top }), KEPT_SCROLL_TOP);

    writeDriStatus(devaim, { summary: 'Remind the members and their team lead.', specs: generateSpecs(LONG_LIST_LENGTH + 1) });

    await devaim.page.getByText('Remind the members and their team lead.').waitFor();
    const box = await findScrollBox(devaim, 'Specs').evaluate((element) => ({
      isFocused: element === document.activeElement,
      scrollTop: element.scrollTop,
    }));
    assert.deepEqual(box, { isFocused: true, scrollTop: KEPT_SCROLL_TOP });
  });

  itParam('fits the box to a window ${value} pixels high', [700, 1000], async (windowHeight) => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openDriDashboard(devaim, { specs: generateSpecs(LONG_LIST_LENGTH) });

    await devaim.app.evaluate(({ BrowserWindow }, height) => BrowserWindow.getAllWindows()[0]?.setContentSize(1480, height), windowHeight);

    await devaim.page.waitForFunction((height) => window.innerHeight === height, windowHeight);
    assert.deepEqual(await readBoxSize(findScrollBox(devaim, 'Specs')), { height: windowHeight * 0.4, isScrollable: true });
  });
});

async function openDriDashboard(
  devaim: DevaimSession,
  status: { summary?: string; specs?: object[]; questions?: object[] },
): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: DRI_ISSUE.title, typeLabel: 'domain.projectTypes.dri.label' });
  writeDriStatus(devaim, { summary: SUMMARY, ...status });
  await devaim.page.getByText(SUMMARY).waitFor();
}

function writeDriStatus(devaim: DevaimSession, status: object): void {
  writeStatusFile(devaim, JSON.stringify(status));
}

function writeStatusFile(devaim: DevaimSession, content: string): void {
  const { worktreePath } = devaim.fetchProject(DRI_ISSUE.number);
  fs.writeFileSync(path.join(worktreePath, '.devaim', 'dri-status.json'), content);
}

function findDashboard(devaim: DevaimSession): Locator {
  return devaim.page.getByRole('tabpanel', { name: 'Dashboard' });
}

// The specs or the questions that show in a box, each on one line.
function listLines(box: Locator): Promise<string[]> {
  return listTexts(box.getByRole('listitem'));
}

async function listTexts(elements: Locator): Promise<string[]> {
  const texts = await elements.allInnerTexts();
  return texts.map((text) => text.replace(/\s+/g, ' '));
}

function generateSpecs(count: number): object[] {
  return Array.from({ length: count }, (_, index) => ({ title: `Spec ${index + 1}`, status: 'filled', source: 'Product brief' }));
}

function generateQuestions(count: number, status: 'open' | 'answered'): object[] {
  return Array.from({ length: count }, (_, index) => ({
    question: `Question ${status} ${index + 1}`,
    owner: 'Product designer',
    status,
    answer: status === 'answered' ? 'Yes' : '',
  }));
}

function findScrollBox(devaim: DevaimSession, cardTitle: string) {
  return devaim.page.getByRole('region', { name: new RegExp(`^${cardTitle}`) });
}

function readBoxSize(box: ReturnType<typeof findScrollBox>) {
  return box.evaluate((element) => ({ height: element.clientHeight, isScrollable: element.scrollHeight > element.clientHeight }));
}

function readTop(locator: ReturnType<typeof findScrollBox>) {
  return locator.evaluate((element) => element.getBoundingClientRect().top);
}

function computeMaximumHeight(devaim: DevaimSession) {
  return devaim.page.evaluate(() => Math.round(Math.max(240, window.innerHeight * 0.4)));
}

async function tabTo(devaim: DevaimSession, target: ReturnType<typeof findScrollBox>): Promise<void> {
  await devaim.page.getByRole('tab', { name: 'Dashboard' }).focus();
  for (let presses = 0; presses < MAXIMUM_TAB_PRESSES; presses++) {
    await devaim.page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  assert.fail(`Tab did not reach the box in ${MAXIMUM_TAB_PRESSES} presses`);
}

async function waitForWheelScroll(devaim: DevaimSession) {
  const dashboard = await devaim.page.getByRole('tabpanel', { name: 'Dashboard' }).elementHandle();
  await devaim.page.waitForFunction(
    (panel) => [panel, ...panel.querySelectorAll('[role="region"]')].some((element) => element.scrollTop > 0),
    dashboard,
  );
}
