import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { isProcessAlive } from './support/process-tree.ts';
import { findAgentMessage, findSidebarProject, sendToAgent, waitForAgent } from './support/project-steps.ts';
import { listProcessIdsWorkingIn } from './support/run-processes.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const BRIEF_PROMPT = 'Read .devaim/brief.md and follow it.';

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
    assert.equal(await again.getByText(BRIEF_PROMPT).count(), 1);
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
      BRIEF_PROMPT,
      'Ask for a permission.',
      'Do this too.',
    ]);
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
    await region.evaluate((element) => {
      element.scrollTop = 0;
    });
    await devaim.page.waitForTimeout(500);
    const top = await region.evaluate((element) => element.scrollTop);

    assert.deepEqual({ isAtEnd: whileFollowing < LINE_PX, top }, { isAtEnd: true, top: 0 });
  });
});

// devaim on a project that is ready, whose agent has started.
async function openProject() {
  const project = generateProject({ worktreePath: createTemporaryDirectory(), model: null });
  const devaim: DevaimSession = await launchDevaim({ userDataFiles: { 'projects.json': [project] } });
  after(() => devaim.close());
  await findSidebarProject(devaim, project.issue.title).click();
  return { devaim, project, agent: await waitForAgent(devaim.page) };
}

async function waitForAnswers(agent: Locator, count: number): Promise<void> {
  await waitUntil(async () => (await agent.getByText('Done.', { exact: true }).count()) === count);
}

// Who said each turn, from the first. The Markdown of an answer is an article too, without a name.
function listSaid(agent: Locator): Promise<string[]> {
  return agent.getByRole('article').evaluateAll((turns) => turns.flatMap((turn) => turn.ariaLabel ?? []));
}
