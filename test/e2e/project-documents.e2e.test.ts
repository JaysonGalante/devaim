import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import type { MessageKey } from '#shared/i18n/text.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim } from './support/launch-devaim.ts';
import { answerMainProcessCalls, countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from './support/project-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const BUG = { number: 101, title: 'CSV import ignores the row limit' };
const FEATURE = { number: 103, title: 'Bulk archive of board cards' };
const NOTES = '# Notes\n\nFirst.\n';
const AGENT_NOTES = '# Notes\n\nFrom the agent.\n';
const QUESTION = 'The agent changed this file while you were editing it.';
// Longer than what a change of the user or of the agent takes to reach the other side. The editor saves 0.8 s after the
// last key, and the window hears of a new file after 0.15 s.
const SETTLE_MS = 1200;

describe('Issue and Decisions', () => {
  it('show the issue with its images, and read it from its source on Refresh', async () => {
    const devaim = await launchWithProject(FEATURE);
    const panel = await openTab(devaim, 'Issue');
    await panel.getByRole('heading', { name: FEATURE.title }).waitFor();
    writeFile(devaim, FEATURE, 'issue-media/screen.svg', buildSquare(120));
    writeFile(devaim, FEATURE, 'issue.md', '# Changed by hand\n\n![Screen](issue-media/screen.svg)\n');
    await panel.getByRole('heading', { name: 'Changed by hand' }).waitFor();
    const height = await readImageHeight(panel.getByRole('img', { name: 'Screen' }));

    await findRefresh(panel).click();
    await panel.getByRole('heading', { name: FEATURE.title }).waitFor();

    assert.deepEqual(
      { height, isStillChanged: readFile(devaim, FEATURE, 'issue.md').includes('by hand') },
      { height: 120, isStillChanged: false },
    );
  });

  it('show the decisions as the agent writes them, and say when there is none', async () => {
    const devaim = await launchWithProject(FEATURE);
    const panel = await openTab(devaim, 'Decisions');
    const none = panel.getByText(/^No decision yet\./);
    await none.waitFor();

    writeFile(devaim, FEATURE, 'decisions.md', '# Decisions\n\n1. Use a flag.\n');
    await panel.getByText('Use a flag.').waitFor();
    const isNoneShown = await none.isVisible();
    fs.rmSync(findPath(devaim, FEATURE, 'decisions.md'));
    await none.waitFor();

    assert.deepEqual(
      { isNoneShown, isDecisionLeft: await panel.getByText('Use a flag.').isVisible() },
      { isNoneShown: false, isDecisionLeft: false },
    );
  });

  it('keep the selected text, the focus and the scroll while the file changes elsewhere', async () => {
    const devaim = await launchWithProject(FEATURE);
    const decisions = Array.from({ length: 60 }, (_, index) => `Decision ${index} on [page ${index}](https://example.com/${index}).`);
    writeFile(devaim, FEATURE, 'decisions.md', `${decisions.join('\n\n')}\n`);
    const panel = await openTab(devaim, 'Decisions');
    const link = panel.getByRole('link', { name: 'page 30', exact: true });
    await link.focus();
    await panel.getByText('Decision 31 on').selectText();
    const place = await readPlace(link);

    writeFile(devaim, FEATURE, 'decisions.md', `${decisions.join('\n\n')}\n\nOne more.\n`);
    await panel.getByText('One more.').waitFor();

    assert.deepEqual(
      { selected: await readSelection(devaim), isFocused: await waitForFocus(link), place: await readPlace(link) },
      { selected: 'Decision 31 on page 31.', isFocused: true, place },
    );
  });

  it('refresh the issue once at a time, and say in the tab why it failed until a refresh works', async () => {
    const devaim = await launchWithProject(FEATURE);
    const panel = await openTab(devaim, 'Issue');
    await panel.getByRole('heading', { name: FEATURE.title }).waitFor();
    await answerMainProcessCalls(devaim.app, 'refreshIssue', [{ error: 'gh: Not Found (HTTP 404)' }]);
    const countRefreshes = await countMainProcessCalls(devaim.app, 'refreshIssue');
    const release = await holdMainProcessCalls(devaim.app, 'refreshIssue');

    await findRefresh(panel).click();
    await panel.getByRole('button', { name: 'Refresh from source', disabled: true }).click({ force: true, timeout: 3000 });
    await release();
    await panel.getByRole('alert').waitFor();
    const onceFailed = { refreshes: await countRefreshes(), reason: await panel.getByRole('alert').textContent() };
    await findRefresh(panel).click();
    await panel.getByRole('alert').waitFor({ state: 'hidden' });

    assert.deepEqual(
      {
        onceFailed,
        isReasonLeft: await devaim.page.getByText('gh: Not Found').isVisible(),
        isIssueShown: await panel.getByRole('heading', { name: FEATURE.title }).isVisible(),
      },
      {
        onceFailed: { refreshes: 1, reason: 'gh: Not Found (HTTP 404)' },
        isReasonLeft: false,
        isIssueShown: true,
      },
    );
  });

  it('show the new image of the issue once refreshed, even under the name of the old one', async () => {
    const devaim = await launchWithProject(FEATURE);
    const panel = await openTab(devaim, 'Issue');
    writeFile(devaim, FEATURE, 'issue-media/image.svg', buildSquare(120));
    writeFile(devaim, FEATURE, 'issue.md', '# Two screens\n\n![Screen](issue-media/image.svg)\n');
    const image = panel.getByRole('img', { name: 'Screen' });
    await image.waitFor();
    const before = await readImageHeight(image);
    await answerMainProcessCalls(devaim.app, 'refreshIssue', [{ value: undefined }]);
    writeFile(devaim, FEATURE, 'issue-media/image.svg', buildSquare(60));

    await findRefresh(panel).click();
    await waitUntil(async () => (await readImageHeight(image)) === 60);

    assert.deepEqual({ before, after: await readImageHeight(image) }, { before: 120, after: 60 });
  });

  it('say why the file cannot be read, and read it again as the tab shows', async () => {
    const devaim = await launchWithProject(FEATURE);
    writeFile(devaim, FEATURE, 'decisions.md', '# Decisions\n');
    await answerMainProcessCalls(devaim.app, 'readDevaimFile', [{ error: 'EACCES: permission denied' }]);

    const panel = await openTab(devaim, 'Decisions');
    await panel.getByRole('alert').waitFor({ timeout: 3000 });
    const reason = await panel.getByRole('alert').textContent();
    await openTab(devaim, 'Issue');
    await openTab(devaim, 'Decisions');
    await panel.getByRole('heading', { name: 'Decisions' }).waitFor();

    assert.deepEqual(
      { reason, isReasonLeft: await panel.getByRole('alert').isVisible() },
      { reason: 'EACCES: permission denied', isReasonLeft: false },
    );
  });
});

describe('Investigation', () => {
  it('leaves the file as it is until the user types, then saves a moment later', async () => {
    const written = 'Notes\n=====\n\nFirst.\n';
    const devaim = await launchWithInvestigation(written);
    await wait(SETTLE_MS);
    const onceOpen = { file: readInvestigation(devaim), status: await readStatus(devaim) };

    await typeAfter(devaim, 'First.', ' Mine.');
    await waitForStatus(devaim, /^Unsaved changes$/);
    const whileUnsaved = readInvestigation(devaim);
    await waitForStatus(devaim, /^Saved$/);

    assert.deepEqual(
      { onceOpen, whileUnsaved, isSaved: readInvestigation(devaim).includes('First. Mine.') },
      { onceOpen: { file: written, status: 'Saved' }, whileUnsaved: written, isSaved: true },
    );
  });

  it('shows what the agent writes while the user changed nothing', async () => {
    const devaim = await launchWithInvestigation(NOTES);

    writeInvestigation(devaim, AGENT_NOTES);
    await findText(devaim).getByText('From the agent.').waitFor();

    assert.deepEqual(
      { status: await readStatus(devaim), isAsked: await findQuestion(devaim).isVisible(), file: readInvestigation(devaim) },
      { status: 'Updated by the agent', isAsked: false, file: AGENT_NOTES },
    );
  });

  it('asks which version to keep when the agent writes while the user does, and loads the one of the agent', async () => {
    const devaim = await launchWithQuestion();
    const whileAsked = { file: readInvestigation(devaim), status: await readStatus(devaim) };

    await findChoice(devaim, 'shared.markdown.loadAgentVersion').click();
    await findText(devaim).getByText('From the agent.').waitFor();
    await wait(SETTLE_MS);

    assert.deepEqual(
      {
        whileAsked,
        status: await readStatus(devaim),
        isAsked: await findQuestion(devaim).isVisible(),
        text: await readText(devaim),
        file: readInvestigation(devaim),
      },
      {
        whileAsked: { file: AGENT_NOTES, status: 'Unsaved changes' },
        status: 'Loaded the agent version',
        isAsked: false,
        text: 'Notes\nFrom the agent.',
        file: AGENT_NOTES,
      },
    );
  });

  it('keeps the version of the user when asked to, over the one of the agent', async () => {
    const devaim = await launchWithQuestion();

    await findChoice(devaim, 'shared.markdown.keepMine').click();
    await waitForStatus(devaim, /^Saved$/);

    assert.deepEqual(
      { isAsked: await findQuestion(devaim).isVisible(), file: readInvestigation(devaim) },
      { isAsked: false, file: '# Notes\n\nFirst. Mine.\n' },
    );
  });

  it('gives the text of the user back with an undo, once the version of the agent is loaded', async () => {
    const devaim = await launchWithQuestion();
    // An undo takes back at once what was changed within half a second.
    await wait(SETTLE_MS);
    await findChoice(devaim, 'shared.markdown.loadAgentVersion').click();
    await findText(devaim).getByText('From the agent.').click();
    await wait(SETTLE_MS);

    await devaim.page.keyboard.press('ControlOrMeta+z');
    await waitUntil(() => readInvestigation(devaim) !== AGENT_NOTES);

    assert.deepEqual(
      { text: await readText(devaim), file: readInvestigation(devaim) },
      { text: 'Notes\nFirst. Mine.', file: '# Notes\n\nFirst. Mine.\n' },
    );
  });

  it('saves what the user typed right before another tab, then another project, shows', async () => {
    const devaim = await launchWithProject(FEATURE);
    await addProject(devaim, BUG);
    writeInvestigation(devaim, NOTES);
    await openTab(devaim, 'Investigation');

    await typeAfter(devaim, 'First.', ' One.');
    await openTab(devaim, 'Changes');
    await waitForSave(devaim, 'One.');
    const underTab = readInvestigation(devaim);
    await openTab(devaim, 'Investigation');
    await typeAfter(devaim, 'First. One.', ' Two.');
    await findSidebarProject(devaim, FEATURE.title).click();
    await waitForSave(devaim, 'Two.');

    assert.deepEqual(
      { underTab, underProject: readInvestigation(devaim) },
      { underTab: '# Notes\n\nFirst. One.\n', underProject: '# Notes\n\nFirst. One. Two.\n' },
    );
  });

  it('says why a save failed, and saves again with the next change', async () => {
    const devaim = await launchWithInvestigation(NOTES);
    await answerMainProcessCalls(devaim.app, 'writeDevaimFile', [{ error: 'ENOSPC: no space left on device' }]);

    await typeAfter(devaim, 'First.', ' Mine.');
    await waitForStatus(devaim, /^Not saved: .*ENOSPC: no space left on device$/);
    const onceFailed = readInvestigation(devaim);
    await devaim.page.keyboard.type(' More.');
    await waitForSave(devaim, 'More.');
    await waitForStatus(devaim, /^Saved$/);

    assert.deepEqual({ onceFailed, file: readInvestigation(devaim) }, { onceFailed: NOTES, file: '# Notes\n\nFirst. Mine. More.\n' });
  });

  it('deletes a project whose question waits, and writes nothing back', async () => {
    const devaim = await launchWithQuestion();
    const { worktreePath } = devaim.fetchProject(BUG.number);
    await answerNextConfirmation(devaim.app, true);

    await devaim.page.getByRole('main').getByRole('button', { name: 'Delete', exact: true }).click();
    await devaim.page.getByRole('heading', { name: BUG.title }).waitFor({ state: 'detached' });
    await wait(SETTLE_MS);

    assert.equal(fs.existsSync(worktreePath), false);
  });
});

describe('Investigation, whose text is never lost', () => {
  it('keeps the text of the agent and the word that the user composes meanwhile, such as in Japanese', async () => {
    const devaim = await launchWithInvestigation(NOTES);
    await typeAfter(devaim, 'First.', ' ');
    const composer = await devaim.page.context().newCDPSession(devaim.page);
    const compose = (word: string) =>
      composer.send('Input.imeSetComposition', { text: word, selectionStart: word.length, selectionEnd: word.length });
    await compose('にほ');
    await waitForSave(devaim, 'にほ');

    writeInvestigation(devaim, AGENT_NOTES);
    await findText(devaim).getByText('From the agent.').waitFor();
    await compose('にほんご');
    await composer.send('Input.insertText', { text: '日本語' });
    await waitForSave(devaim, '日本語');

    const [text, file] = [await readText(devaim), readInvestigation(devaim)];
    assert.deepEqual(
      [text, file].map((content) => ({ hasAgent: content.includes('From the agent.'), hasWord: content.includes('日本語') })),
      [
        { hasAgent: true, hasWord: true },
        { hasAgent: true, hasWord: true },
      ],
    );
  });
});

async function launchWithProject(issue: { title: string }): Promise<DevaimSession> {
  const devaim = await launchDevaim();
  after(() => devaim.close());
  await addProject(devaim, issue);
  return devaim;
}

async function addProject(devaim: DevaimSession, { title }: { title: string }): Promise<void> {
  const typeLabel = title === BUG.title ? 'domain.projectTypes.bug.label' : 'domain.projectTypes.feature.label';
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: title, typeLabel });
}

async function launchWithInvestigation(markdown: string): Promise<DevaimSession> {
  const devaim = await launchWithProject(BUG);
  writeInvestigation(devaim, markdown);
  await openTab(devaim, 'Investigation');
  return devaim;
}

// The agent wrote its version while the user typed: devaim waits for the user to choose one.
async function launchWithQuestion(): Promise<DevaimSession> {
  const devaim = await launchWithInvestigation(NOTES);
  await typeAfter(devaim, 'First.', ' Mine.');
  writeInvestigation(devaim, AGENT_NOTES);
  await findQuestion(devaim).waitFor();
  return devaim;
}

async function openTab(devaim: DevaimSession, name: 'Issue' | 'Decisions' | 'Investigation' | 'Changes'): Promise<Locator> {
  await devaim.page.getByRole('tab', { name, exact: true }).click();
  if (name === 'Investigation') await waitUntil(async () => /^(?:Saved|Unsaved changes)$/.test(await readStatus(devaim)));
  return findPanel(devaim, name);
}

function findPanel({ page }: DevaimSession, name: string): Locator {
  return page.getByRole('tabpanel', { name, exact: true });
}

function findRefresh(panel: Locator): Locator {
  return panel.getByRole('button', { name: 'Refresh from source' });
}

// The editor draws a second text box, hidden, after its own.
function findText(devaim: DevaimSession): Locator {
  return findPanel(devaim, 'Investigation').getByRole('textbox').first();
}

function findQuestion(devaim: DevaimSession): Locator {
  return findPanel(devaim, 'Investigation').getByText(QUESTION);
}

function findChoice(devaim: DevaimSession, key: MessageKey): Locator {
  return findPanel(devaim, 'Investigation').getByRole('button', { name: devaim.t(key), exact: true });
}

async function typeAfter(devaim: DevaimSession, words: string, typed: string): Promise<void> {
  await findText(devaim).getByText(words, { exact: true }).click();
  await devaim.page.keyboard.press('End');
  await devaim.page.keyboard.type(typed);
}

async function readText(devaim: DevaimSession): Promise<string> {
  return (await findText(devaim).innerText()).replace(/\n+/g, '\n').trim();
}

async function readStatus(devaim: DevaimSession): Promise<string> {
  return (await findPanel(devaim, 'Investigation').getByRole('status').first().textContent()) ?? '';
}

async function waitForStatus(devaim: DevaimSession, status: RegExp): Promise<void> {
  await findPanel(devaim, 'Investigation').getByRole('status').filter({ hasText: status }).first().waitFor();
}

// The status says that the text is saved until the editor reports the last key: the file tells the end of the save.
async function waitForSave(devaim: DevaimSession, typed: string): Promise<void> {
  await waitUntil(() => readInvestigation(devaim).includes(typed));
}

function findPath(devaim: DevaimSession, { number }: { number: number }, name: string): string {
  return path.join(devaim.fetchProject(number).worktreePath, '.devaim', name);
}

function readFile(devaim: DevaimSession, issue: { number: number }, name: string): string {
  return fs.readFileSync(findPath(devaim, issue, name), 'utf8');
}

function writeFile(devaim: DevaimSession, issue: { number: number }, name: string, content: string): void {
  const filePath = findPath(devaim, issue, name);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function readInvestigation(devaim: DevaimSession): string {
  return readFile(devaim, BUG, 'investigation.md');
}

function writeInvestigation(devaim: DevaimSession, content: string): void {
  writeFile(devaim, BUG, 'investigation.md', content);
}

function buildSquare(size: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" fill="teal"/></svg>`;
}

function readImageHeight(image: Locator): Promise<number> {
  return image.evaluate(async (element: HTMLImageElement) => {
    await element.decode().catch(() => {});
    return element.naturalHeight;
  });
}

function readPlace(element: Locator): Promise<number> {
  return element.evaluate((candidate) => Math.round(candidate.getBoundingClientRect().top));
}

function readSelection({ page }: DevaimSession): Promise<string> {
  return page.evaluate(() => String(document.getSelection()));
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
