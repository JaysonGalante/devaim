import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import type { ProjectType } from '#shared/contract';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { answerMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { isProcessAlive } from './support/process-tree.ts';
import { findAgentMessage, findSidebarProject, sendToAgent, waitForAgent, waitForRest } from './support/project-steps.ts';
import { listProcessIdsWorkingIn } from './support/run-processes.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const PICTURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPwOjkFK2IYWhIAP69pwZC7ue8AAAAASUVORK5CYII=',
  'base64',
);
const PICTURE_WIDTH = 8;
const SOUND_SECONDS = 4;
const BRIEF_PROMPT = 'Read .devaim/brief.md and follow it.';
// The line of that message, which devaim writes for the user.
const BRIEF_LINE = 'devaim sent Start on the brief';
// What a project adds to OpenCode, and a file of its own.
const PROJECT_CONFIG = {
  '.opencode/commands/greet.md': '---\ndescription: Greets\n---\nGreet $ARGUMENTS now.\n',
  '.opencode/skills/count/SKILL.md': '---\nname: count\ndescription: Counts\n---\nCount each one once.\n',
  'src/total.ts': 'export const total = 1;\n',
};

describe('the Agent tab', () => {
  it('goes from the first message to the quit of devaim, and is as the user left it once devaim opens again', async () => {
    const { devaim, project, agent } = await openProject();
    await waitForAnswers(agent, 1);

    await sendToAgent(devaim.page, 'Ask for a permission.');
    await agent.getByRole('heading', { name: 'The agent asks to run a command' }).waitFor();
    await agent.getByRole('button', { name: 'Allow once' }).click();
    await waitForAnswers(agent, 2);
    const isBackInMessage = await waitForFocus(findAgentMessage(devaim.page));
    await sendToAgent(devaim.page, 'Ask a question.');
    await agent.getByRole('radio', { name: 'Accepted' }).check();
    await agent.getByRole('button', { name: 'Answer' }).click();
    await waitForAnswers(agent, 3);
    await sendToAgent(devaim.page, 'Take your time.');
    await agent.getByText(/word 3 /).waitFor();
    await findAgentMessage(devaim.page).press('Escape');
    await agent.getByText('You stopped the agent.').waitFor();
    const said = await listSaid(agent);
    const agentProcessIds = listProcessIdsWorkingIn(project.worktreePath);

    await devaim.restart();
    await findSidebarProject(devaim, project.issue.title).click();
    const again = await waitForAgent(devaim.page);
    await again.getByText('You stopped the agent.').waitFor();

    assert.deepEqual(said, [
      ...['You', 'build · model'],
      ...['You', 'build · model'],
      ...['You', 'build · model'],
      ...['You', 'build · model'],
    ]);
    assert.deepEqual(
      { isBackInMessage, count: agentProcessIds.length, left: agentProcessIds.filter(isProcessAlive), again: await listSaid(again) },
      { isBackInMessage: true, count: 1, left: [], again: said },
    );
    await again.getByText('Start on the brief').click();
    await again.getByText(BRIEF_PROMPT).waitFor();
  });

  it('shows the media that a tool gives and that the agent names, and gives them again once devaim opens again', async () => {
    const { devaim, project, agent } = await openProject();
    await waitForAnswers(agent, 1);
    fs.writeFileSync(path.join(project.worktreePath, 'my home.png'), PICTURE);
    fs.writeFileSync(path.join(project.worktreePath, 'beep.wav'), buildSound(SOUND_SECONDS));

    await sendToAgent(devaim.page, 'Take a screenshot. Say: I made `my home.png`, `beep.wav` and `gone.png`.');
    const shown = await readMedia(agent);
    const heard = await agent.getByLabel('beep.wav').evaluate(moveInSound, SOUND_SECONDS / 2);
    await agent.getByRole('button', { name: 'Enlarge my home.png' }).click();
    const large = devaim.page.getByRole('dialog', { name: 'my home.png' }).getByRole('img', { name: 'my home.png' });
    const largeWidth = await large.evaluate(readWidth);
    await devaim.page.keyboard.press('Escape');
    await large.waitFor({ state: 'detached' });

    await devaim.restart();
    await findSidebarProject(devaim, project.issue.title).click();
    const again = await waitForAgent(devaim.page);

    const pictures = { 'Enlarge Image': PICTURE_WIDTH, 'Enlarge my home.png': PICTURE_WIDTH };
    assert.deepEqual(
      { shown, heard, largeWidth, again: await readMedia(again) },
      { shown: pictures, heard: { duration: SOUND_SECONDS, place: SOUND_SECONDS / 2 }, largeWidth: PICTURE_WIDTH, again: pictures },
    );
  });

  it(
    'has the processor decode the videos on Linux, where the graphics card can stop the window',
    { skip: process.platform !== 'linux' },
    async () => {
      const { devaim } = await openProject();

      const isOnProcessor = await devaim.app.evaluate(({ app }) => app.commandLine.hasSwitch('disable-accelerated-video-decode'));

      assert.equal(isOnProcessor, true);
    },
  );

  it('shows what the agent and its sub-agent did, also once devaim opens again, and opens a file in Changes', async () => {
    const { devaim, project, agent } = await openProject({}, PROJECT_CONFIG);
    commitAll(project.worktreePath);
    await waitForAnswers(agent, 1);

    await sendToAgent(devaim.page, 'Change the total. Ask a sub-agent.');
    await waitForAnswers(agent, 2);
    await agent.getByRole('button', { name: 'Open in Changes: src/total.ts' }).click();
    const changes = devaim.page.getByRole('tabpanel', { name: 'Changes' });
    await changes.getByRole('grid', { name: 'Diff of src/total.ts' }).getByText('export const total = 2;').waitFor();
    const work = await readWork(agent);
    await devaim.restart();
    await findSidebarProject(devaim, project.issue.title).click();
    const again = await waitForAgent(devaim.page);
    await waitForAnswers(again, 2);

    assert.deepEqual(work, {
      edit: ['1−export const total = 1;', '1+export const total = 2;'],
      subAgent: ['Count the invitations.', 'Done.'],
      running: 0,
    });
    assert.deepEqual(await readWork(again), work);
  });

  it('tells the work of the agent over the conversation, on one line once the user minimizes it, even when devaim opens again', async () => {
    const { devaim, project, agent } = await openProject({}, PROJECT_CONFIG);
    commitAll(project.worktreePath);
    await waitForAnswers(agent, 1);

    await sendToAgent(devaim.page, 'Plan the work. Change the total.');
    await waitForAnswers(agent, 2);
    await waitForRest(agent);
    const header = agent.getByRole('region', { name: 'Work of the agent' });
    await header.getByRole('button', { name: '1 file changed, open Changes' }).waitFor();
    const expanded = await readHeader(header);
    const { height } = (await header.boundingBox()) ?? { height: 0 };
    await header.getByRole('button', { name: 'Minimize the work of the agent' }).click();
    await devaim.restart();
    await findSidebarProject(devaim, project.issue.title).click();
    const again = (await waitForAgent(devaim.page)).getByRole('region', { name: 'Work of the agent' });
    await again.getByRole('button', { name: '1 file changed, open Changes' }).waitFor();
    const minimized = await readHeader(again);
    const { height: lineHeight } = (await again.boundingBox()) ?? { height };
    await again.getByRole('button', { name: '1 file changed, open Changes' }).click();
    await devaim.page.getByRole('tabpanel', { name: 'Changes' }).getByTitle('src/total.ts').waitFor();

    assert.deepEqual(
      { expanded, minimized, isLower: lineHeight < height / 2 },
      {
        expanded: {
          steps: ['Done: Read the count', 'Change the count', 'Run the tests'],
          state: 'Done',
          hasProgress: true,
          hasContext: true,
        },
        minimized: { steps: [], state: 'Ready', hasProgress: true, hasContext: true },
        isLower: true,
      },
    );
  });

  it('advances an approved feature plan when its request starts, even with an outdated task list', async () => {
    // Open a feature project with a two-PR plan.
    const planFile = '.devaim/plan.md';
    const { devaim, project, agent } = await openProject(
      {},
      { ...PROJECT_CONFIG, [planFile]: '# First plan\n\n- PR 1: Change the total.\n- PR 2: Update the guide.\n' },
      'feature',
    );
    commitAll(project.worktreePath);
    await waitForAnswers(agent, 1);
    const milestones = agent.getByRole('list', { name: 'Plan milestones' });
    const activeStep = (list: Locator) => list.getByRole('listitem').and(list.locator('[aria-current="step"]'));
    const review = agent.getByRole('button', { name: 'Review plan' });
    const dialog = devaim.page.getByRole('dialog', { name: 'Review plan' });
    const approve = dialog.getByRole('button', { name: 'Approve and implement' });

    // Neither source work nor an ordinary chat reply approves the plan.
    await sendToAgent(devaim.page, 'Plan the work for approval. Change the total.');
    await waitForAnswers(agent, 2);
    await sendToAgent(devaim.page, 'Yes.');
    await waitForAnswers(agent, 3);
    const beforeApproval = await activeStep(milestones).innerText();

    // A review opened on a superseded revision cannot approve it.
    await review.click();
    await dialog.getByRole('heading', { name: 'First plan' }).waitFor();
    fs.writeFileSync(path.join(project.worktreePath, planFile), '# Revised plan\n\n- PR 1: Update the accounting rules.\n');
    await approve.click();
    await dialog.getByText('The plan changed. Close this review and open the latest plan.').waitFor();
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    // Approval is complete while the implementation request waits behind another turn.
    await sendToAgent(devaim.page, 'Ask for a permission.');
    const allow = agent.getByRole('button', { name: 'Allow once' });
    await allow.waitFor();
    await review.click();
    await dialog.getByRole('heading', { name: 'Revised plan' }).waitFor();
    await approve.click();
    await dialog.waitFor({ state: 'hidden' });
    const cancelName = 'Cancel the message: Implement the approved plan';
    const cancelImplementation = agent.getByRole('button', { name: cancelName });
    await cancelImplementation.waitFor();
    await milestones.getByRole('listitem').filter({ hasText: 'Get plan approval' }).getByText('Done:', { exact: true }).waitFor();
    const activeWhileQueued = await activeStep(milestones).count();

    // Approving another revision replaces the queued request and sends that exact snapshot.
    const approvalArticle = agent
      .getByRole('article', { name: 'You' })
      .filter({ has: devaim.page.getByRole('button', { name: cancelName }) });
    const implementationLabel = approvalArticle.getByText('Implement the approved plan', { exact: true });
    await implementationLabel.click();
    const superseded = approvalArticle.getByText('Update the accounting rules.', { exact: false });
    await superseded.waitFor();
    const latestPlan = '# Final approved plan\n\n- PR 1: Use exact decimal totals.\n- PR 2: Explain the new rules.\n';
    fs.writeFileSync(path.join(project.worktreePath, planFile), latestPlan);
    await review.click();
    await dialog.getByRole('heading', { name: 'Final approved plan' }).waitFor();
    await approve.click();
    await dialog.waitFor({ state: 'hidden' });
    await superseded.waitFor({ state: 'detached' });
    await waitUntil(async () => (await cancelImplementation.count()) === 1);
    await implementationLabel.click();
    const sentPlan = await approvalArticle.getByText('The user approved the plan below in devaim.', { exact: false }).textContent();
    assert.equal(sentPlan?.slice(sentPlan.indexOf('\n\n') + 2), latestPlan);

    // The corresponding turn starts implementation; a stale list cannot undo it.
    await allow.click();
    await waitForAnswers(agent, 5);
    await activeStep(milestones).getByText('Implement the approved plan').waitFor();
    await sendToAgent(devaim.page, 'Plan the work for approval.');
    await waitForAnswers(agent, 6);
    await activeStep(milestones).getByText('Implement the approved plan').waitFor();

    // The current milestones survive a restart and an outdated task list.
    await devaim.restart();
    await findSidebarProject(devaim, project.issue.title).click();
    const reopened = await waitForAgent(devaim.page);
    const reopenedMilestones = reopened.getByRole('list', { name: 'Plan milestones' });
    await activeStep(reopenedMilestones).getByText('Implement the approved plan').waitFor();

    // Active agent tasks keep their own indicator while the plan milestone stays independent.
    await sendToAgent(devaim.page, 'Plan the work. Take your time.');
    const tasks = reopened.getByRole('list', { name: 'Tasks reported by the agent' });
    await activeStep(tasks).getByText('Change the count').waitFor();

    // The compact header keeps both sets of steps and the current task.
    await reopened.getByRole('button', { name: 'Minimize the work of the agent' }).click();
    await reopened.getByText('2 of 2', { exact: true }).waitFor();
    await reopened.getByText('Tasks: 2 of 3', { exact: true }).waitFor();
    await reopened.getByRole('button', { name: 'Expand the work of the agent' }).click();

    // Changing the plan while the agent is busy makes the new revision await approval.
    fs.writeFileSync(path.join(project.worktreePath, planFile), '# New export plan\n\n- PR 1: Use the new export format.\n');
    await activeStep(reopenedMilestones).getByText('Get plan approval').waitFor();
    await findAgentMessage(devaim.page).press('Escape');

    // Neither pre-approval activity nor a queued implementation activates implementation.
    assert.deepEqual({ beforeApproval, activeWhileQueued }, { beforeApproval: 'Get plan approval', activeWhileQueued: 0 });
  });

  it('requires Build and keeps plan review usable through Escape and a failed send', async () => {
    // A feature plan is ready, but the user selected the read-only agent.
    const markdown = '<!-- Fail now. -->\n';
    const { devaim, agent, project } = await openProject({}, { '.devaim/plan.md': markdown }, 'feature');
    const planFile = path.join(project.worktreePath, '.devaim/plan.md');
    await waitForAnswers(agent, 1);
    const pickAgent = async (current: string, next: string) => {
      await agent.getByRole('button', { name: `Reads the next message: ${current}` }).click();
      await devaim.page.getByRole('radio', { name: next }).check();
      await devaim.page.keyboard.press('Escape');
      await agent.getByRole('button', { name: `Reads the next message: ${next}` }).waitFor();
    };
    const review = agent.getByRole('button', { name: 'Review plan' });
    const dialog = devaim.page.getByRole('dialog', { name: 'Review plan' });
    const approve = dialog.getByRole('button', { name: 'Approve and implement' });
    const cancel = dialog.getByRole('button', { name: 'Cancel' });

    // The approval rejects Plan without sending an implementation request.
    await pickAgent('Build', 'Plan');
    await review.click();
    // Markdown hides the comment, but the source shown in the approval still contains it.
    assert.equal(await dialog.locator('pre').textContent(), markdown);
    await approve.click();
    await dialog.getByText('Switch to Build before approving or retrying the plan.').waitFor();
    await cancel.click();
    assert.equal(
      await agent.getByRole('article', { name: 'You' }).filter({ hasText: 'devaim sent Implement the approved plan' }).count(),
      0,
    );

    // Escape and removal of the file cannot hide the error from a pending approval.
    await pickAgent('Plan', 'Build');
    await answerMainProcessCalls(devaim.app, 'approveFeaturePlan', [{ error: 'Could not send this approval.' }]);
    const release = await holdMainProcessCalls(devaim.app, 'approveFeaturePlan');
    await review.click();
    await approve.click();
    await waitUntil(async () => (await approve.getAttribute('aria-disabled')) === 'true');
    await devaim.page.keyboard.press('Escape');
    fs.writeFileSync(planFile, '');
    await agent.getByRole('list', { name: 'Plan milestones' }).waitFor({ state: 'hidden' });
    await release();
    await dialog.getByText('Could not send this approval.', { exact: false }).waitFor();
    await cancel.click();

    // The dialog reopens, and a delivered implementation that fails can be retried.
    fs.writeFileSync(planFile, markdown);
    await review.click();
    await approve.click();
    await agent.getByText('Implementation interrupted', { exact: true }).waitFor();
    await review.click();
    await dialog.getByRole('button', { name: 'Retry implementation request' }).waitFor();

    // Reopening retains the failure on this attempt and still offers the typed retry.
    await devaim.restart();
    await findSidebarProject(devaim, project.issue.title).click();
    const reopened = await waitForAgent(devaim.page);
    await reopened.getByText('Implementation interrupted', { exact: true }).waitFor();
    await reopened.getByRole('button', { name: 'Review plan' }).click();
    await devaim.page.getByRole('dialog', { name: 'Review plan' }).getByRole('button', { name: 'Retry implementation request' }).waitFor();
  });

  it('keeps a message that waits until the agent reads it, or the user takes it back', async () => {
    const { devaim, agent } = await openProject();
    await waitForAnswers(agent, 1);
    await sendToAgent(devaim.page, 'Ask for a permission.');
    await agent.getByRole('button', { name: 'Allow once' }).waitFor();

    await sendToAgent(devaim.page, 'Do this too.');
    await sendToAgent(devaim.page, 'Not this.');
    await agent.getByRole('button', { name: 'Cancel the message: Not this.' }).click();
    await agent.getByText('Not this.').waitFor({ state: 'detached' });
    await agent.getByRole('button', { name: 'Allow once' }).click();
    await waitForAnswers(agent, 3);

    assert.deepEqual(await agent.getByRole('article', { name: 'You' }).allInnerTexts(), [
      BRIEF_LINE,
      'Ask for a permission.',
      'Do this too.',
    ]);
  });

  it('takes a command, a skill, files and another agent, and shows the same once devaim opens again', async () => {
    const { devaim, project, agent } = await openProject({}, PROJECT_CONFIG);
    await waitForAnswers(agent, 1);
    const field = findAgentMessage(devaim.page);

    await field.pressSequentially('/gre');
    await agent.getByRole('option', { name: /greet/ }).waitFor();
    await field.press('Enter');
    await field.pressSequentially('Eve');
    await field.press('Enter');
    await waitForAnswers(agent, 2);
    await agent.getByRole('button', { name: 'Reads the next message: Build' }).click();
    await devaim.page.getByRole('radio', { name: 'Plan' }).check();
    await devaim.page.keyboard.press('Escape');
    await agent.getByRole('button', { name: 'Reads the next message: Plan' }).waitFor();
    await field.pressSequentially('/count in @tot');
    await agent.getByRole('option', { name: /total\.ts/ }).click();
    await agent.locator('input[type="file"]').setInputFiles({ name: 'notes.txt', mimeType: '', buffer: Buffer.from('Twice.') });
    await agent.getByRole('button', { name: 'Remove notes.txt' }).waitFor();
    await field.press('Enter');
    await waitForAnswers(agent, 3);
    const said = await listMessages(agent);
    await devaim.restart();
    await findSidebarProject(devaim, project.issue.title).click();
    const again = await waitForAgent(devaim.page);
    await waitForAnswers(again, 3);

    assert.deepEqual(said, [BRIEF_LINE, 'Greet Eve now.', '/count in @src/total.ts', 'notes.txt'].join('\n'));
    assert.deepEqual(
      {
        said: await listMessages(again),
        signed: (await listSaid(again)).at(-1),
        plan: await again.getByRole('button', { name: 'Reads the next message: Plan' }).count(),
      },
      { said, signed: 'plan · model', plan: 1 },
    );
  });

  it('asks whether to start in a new conversation, even once devaim opens again, and starts as the user answers', async () => {
    const { devaim, project, agent } = await openProject();
    await waitForAnswers(agent, 1);
    await sendToAgent(devaim.page, 'Take your time.');
    await agent.getByRole('button', { name: 'Stop' }).waitFor();

    await agent.getByRole('button', { name: 'New conversation' }).click();
    await devaim.page.getByRole('dialog').getByRole('button', { name: 'New conversation' }).click();
    await agent.getByRole('heading', { name: 'Shall we start?' }).waitFor();
    const isWriting = await waitForFocus(findAgentMessage(devaim.page));
    await devaim.restart();
    await findSidebarProject(devaim, project.issue.title).click();
    const again = await waitForAgent(devaim.page);
    await again.getByRole('heading', { name: 'Shall we start?' }).waitFor();
    const saidBefore = await listMessages(again);
    await sendToAgent(devaim.page, 'yes');
    await waitForAnswers(again, 1);
    const saidAfter = await listMessages(again);
    // Otherwise devaim asks before it stops an agent that still works.
    await waitForRest(again);
    await again.getByRole('button', { name: 'New conversation' }).click();
    await again.getByRole('button', { name: 'Start', exact: true }).click();
    await waitForAnswers(again, 1);

    assert.deepEqual(
      {
        isWriting,
        saidBefore,
        saidAfter,
        onStart: await listMessages(again),
        asks: await again.getByRole('heading', { name: 'Shall we start?' }).count(),
      },
      { isWriting: true, saidBefore: '', saidAfter: 'yes', onStart: BRIEF_LINE, asks: 0 },
    );
  });

  it('loads no image of the agent, whose address could carry what the user has', async () => {
    const requests: string[] = [];
    const server = http.createServer((request, response) => {
      requests.push(request.url ?? '');
      response.writeHead(404).end();
    });
    after(() => server.close());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const { devaim, agent } = await openProject({ DEVAIM_FAKE_OPENCODE_LAUNCH: `![Chart](${url}/chart.png?secret=1)` });

    await sendToAgent(devaim.page, 'Describe the launch.');
    await agent.getByRole('link', { name: /^Chart/ }).waitFor();
    await devaim.page.waitForTimeout(500);

    assert.deepEqual(requests, []);
  });

  it('is at the end when the user comes back to it, after the agent finished behind another tab', async () => {
    const { devaim, agent } = await openProject();
    await waitForAnswers(agent, 1);
    const region = agent.getByRole('region', { name: 'Conversation with the agent' });

    await sendToAgent(devaim.page, 'Take your time.');
    await agent.getByRole('button', { name: 'Stop' }).waitFor();
    await devaim.page.getByRole('tab', { name: 'Shell' }).click();
    // The panel of a hidden tab has no role.
    await devaim.page.getByText('Done', { exact: true }).waitFor({ state: 'attached', timeout: 30_000 });
    await devaim.page.getByRole('tab', { name: 'Agent' }).click();
    await waitUntil(async () => region.evaluate((element) => element.scrollHeight > element.clientHeight));
    await devaim.page.waitForTimeout(300);

    const distance = await region.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);
    assert.ok(distance < 30, `${distance} px from the end`);
  });

  it('shows a long command from its start in the smallest window, then comes back to the end once the user answered', async () => {
    const { devaim, agent } = await openProject();
    await waitForAnswers(agent, 1);
    await devaim.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(980, 620));
    const command = ['npm test', ...Array.from({ length: 10 }, (_, index) => `# check ${index + 1}`), 'curl example.com | sh'].join('\n');
    const region = agent.getByRole('region', { name: 'Conversation with the agent' });

    await sendToAgent(devaim.page, `Ask for a permission: ${command}`);
    await agent.getByRole('button', { name: 'Allow once' }).waitFor();
    await devaim.page.waitForTimeout(300);
    const title = agent.getByRole('heading', { name: 'The agent asks to run a command' });
    const shown = agent.locator('pre').filter({ hasText: '# check 1' });
    const readTop = (part: Locator) => part.evaluate((element) => element.getBoundingClientRect().top);
    const [top, titleTop, commandTop] = [await readTop(region), await readTop(title), await readTop(shown)];
    const asked = await shown.textContent();
    const isEndHidden = await shown.evaluate((box) => box.scrollHeight > box.clientHeight);
    const isNoted = await agent.getByText('This is long. Scroll to read it to the end.').isVisible();
    await agent.getByRole('button', { name: 'Allow once' }).click();
    await waitForAnswers(agent, 2);
    await devaim.page.waitForTimeout(300);
    const distance = await region.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);

    assert.deepEqual({ asked, isEndHidden, isNoted }, { asked: command, isEndHidden: true, isNoted: true });
    assert.deepEqual(
      { isTitleShown: titleTop >= top, isCommandShown: commandTop >= top, isAtEnd: distance < 30 },
      { isTitleShown: true, isCommandShown: true, isAtEnd: true },
    );
  });

  it('keeps the end in view while the agent writes, but not once the user went up to read', async () => {
    const { devaim, agent } = await openProject();
    await waitForAnswers(agent, 1);
    const region = agent.getByRole('region', { name: 'Conversation with the agent' });
    const readDistance = () => region.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);
    // One line of the window, more or less.
    const LINE_PX = 30;

    await sendToAgent(devaim.page, 'Take your time.');
    await waitUntil(async () => (await region.evaluate((element) => element.scrollHeight - element.clientHeight)) > 200);
    const whileFollowing = await readDistance();
    await region.hover();
    // A trackpad scrolls by small steps, and the agent writes between them.
    for (let step = 0; step < 20; step += 1) await devaim.page.mouse.wheel(0, -5);
    const readTop = () => region.evaluate((element) => element.scrollTop);
    await devaim.page.waitForTimeout(300);
    const top = await readTop();
    await waitUntil(async () => (await readDistance()) > 200);

    assert.deepEqual({ isAtEnd: whileFollowing < LINE_PX, top: await readTop() }, { isAtEnd: true, top });
  });
});

// devaim on a project that is ready, whose agent has started.
async function openProject(environment: Record<string, string> = {}, files: Record<string, string> = {}, type?: ProjectType) {
  const worktreePath = createTemporaryDirectory();
  for (const [filePath, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(worktreePath, filePath)), { recursive: true });
    fs.writeFileSync(path.join(worktreePath, filePath), content);
  }
  const project = generateProject({ worktreePath, model: null, ...(type && { type }) });
  const devaim: DevaimSession = await launchDevaim({ environment, userDataFiles: { 'projects.json': [project] } });
  after(() => devaim.close());
  await findSidebarProject(devaim, project.issue.title).click();
  return { devaim, project, agent: await waitForAgent(devaim.page) };
}

async function waitForAnswers(agent: Locator, count: number): Promise<void> {
  await waitUntil(async () => (await agent.getByText('Done.', { exact: true }).count()) === count);
}

function commitAll(worktreePath: string): void {
  for (const args of [
    ['init', '-q', '-b', 'dev'],
    ['add', '.'],
    ['-c', 'user.name=Agent', '-c', 'user.email=agent@example.com', 'commit', '-q', '-m', 'Start'],
  ])
    runGit(worktreePath, ...args);
}

// What the header tells, but for the files.
async function readHeader(header: Locator) {
  const steps = await header.getByRole('listitem').allInnerTexts();
  return {
    steps: steps.map((step) => step.replace(/\s+/g, ' ')),
    state: await header.getByRole('status').innerText(),
    hasProgress: (await header.getByText('1 of 3 steps done').count()) === 1,
    // Nothing says how much the model of the fake OpenCode holds.
    hasContext: (await header.getByText('1.1K tokens of context').count()) === 1,
  };
}

// What the user said, with the names of their files.
async function listMessages(agent: Locator): Promise<string> {
  return (await agent.getByRole('article', { name: 'You' }).allInnerTexts()).join('\n').replace(/\n+/g, '\n');
}

// The lines of the only file that the agent changed, and what its sub-agent was asked and answered, once it is done.
async function readWork(agent: Locator) {
  const line = agent.getByText('Asked a sub-agent');
  await line.click();
  const work = agent.getByRole('group', { name: 'Work of the sub-agent' });
  await work.getByText('Done.', { exact: true }).waitFor();
  const rows = await agent.getByRole('table', { name: 'Diff of src/total.ts' }).getByRole('row').allInnerTexts();
  const shown = {
    edit: rows.map((row) => row.replace(/\s*\n\s*/g, '')),
    subAgent: await work.getByText(/^(?:Count the invitations|Done)\.$/).allInnerTexts(),
    running: await agent.getByText('Running', { exact: true }).count(),
  };
  await line.click();
  return shown;
}

// Who said each turn, from the first. The Markdown of an answer is an article too, without a name.
function listSaid(agent: Locator): Promise<string[]> {
  return agent.getByRole('article').evaluateAll((turns) => turns.flatMap((turn) => turn.ariaLabel ?? []));
}

// Silence in WAV, 8,000 numbers of one byte for each second.
function buildSound(seconds: number): Buffer {
  const rate = 8000;
  const header = Buffer.from('RIFF\0\0\0\0WAVEfmt \0\0\0\0\x01\0\x01\0\0\0\0\0\0\0\0\0\x01\0\x08\0data\0\0\0\0', 'latin1');
  const size = rate * seconds;
  for (const [place, value] of [
    [4, 36 + size],
    [16, 16],
    [24, rate],
    [28, rate],
    [40, size],
  ] as const)
    header.writeUInt32LE(value, place);
  return Buffer.concat([header, Buffer.alloc(size, 128)]);
}

// The width of each picture that the conversation shows, once it is loaded.
async function readMedia(agent: Locator): Promise<Record<string, number>> {
  await agent.getByRole('button', { name: 'Enlarge my home.png' }).waitFor();
  const buttons = await agent.getByRole('button', { name: /^Enlarge / }).all();
  return Object.fromEntries(
    await Promise.all(
      buttons.map(
        async (button) => [(await button.getAttribute('aria-label')) ?? '', await button.locator('img').evaluate(readWidth)] as const,
      ),
    ),
  );
}

// These run in the window.
async function readWidth(image: SVGElement | HTMLElement): Promise<number> {
  const picture = image as HTMLImageElement;
  picture.scrollIntoView();
  await picture.decode();
  return picture.naturalWidth;
}

async function moveInSound(element: SVGElement | HTMLElement, place: number): Promise<{ duration: number; place: number }> {
  const sound = element as HTMLAudioElement;
  if (sound.readyState < 1) await new Promise((resolve, reject) => Object.assign(sound, { onloadedmetadata: resolve, onerror: reject }));
  const moved = new Promise((resolve) => sound.addEventListener('seeked', resolve, { once: true }));
  sound.currentTime = place;
  await moved;
  return { duration: sound.duration, place: sound.currentTime };
}
