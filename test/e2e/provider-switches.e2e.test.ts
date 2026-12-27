import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { readAccessibleDescription } from './support/accessibility-tree.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { findSidebarProject, openNewProjectModels, openProjectModels } from './support/project-steps.ts';
import { openSettingsSection } from './support/settings-steps.ts';

const OPUS = { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5' };

describe('model provider switches', () => {
  it('takes the models of a provider turned off out of the model picker, and keeps its card', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Model providers');

    await devaim.page.getByRole('switch', { name: 'Use Claude API' }).click();

    await findProviderCard(devaim, 'Claude API').getByText('Off', { exact: true }).waitFor();
    assert.deepEqual(await listNewProjectModels(devaim), ['OpenCode default', 'GPT-5']);
  });

  it('brings the models of a provider back once it is turned on again', async () => {
    const devaim = await launchDevaim({ settings: { disabledProviderIds: ['anthropic'] } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Model providers');

    await devaim.page.getByRole('switch', { name: 'Use Claude API' }).click();

    await findProviderCard(devaim, 'Claude API').getByText('Off', { exact: true }).waitFor({ state: 'detached' });
    assert.deepEqual(await listNewProjectModels(devaim), ['OpenCode default', OPUS.name, 'GPT-5']);
  });

  it('keeps the free models of OpenCode out of the model picker until they are turned on', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_OPENCODE_FREE_MODELS: '1' } });
    after(() => devaim.close());
    const modelsWhileOff = await listNewProjectModels(devaim);
    await devaim.page.keyboard.press('Escape');
    await devaim.page.getByRole('dialog', { name: 'New project', includeHidden: true }).waitFor({ state: 'detached' });
    await openSettingsSection(devaim, 'Model providers');
    const freeModels = devaim.page.getByRole('switch', { name: 'OpenCode free models' });

    await freeModels.click();

    await devaim.page.waitForFunction((element) => (element as HTMLInputElement | null)?.checked, await freeModels.elementHandle());
    assert.deepEqual(
      { modelsWhileOff, modelsWhileOn: await listNewProjectModels(devaim, 'Big Pickle') },
      {
        modelsWhileOff: ['OpenCode default', OPUS.name, 'GPT-5'],
        modelsWhileOn: ['OpenCode default', OPUS.name, 'GPT-5', 'Big Pickle'],
      },
    );
  });

  it('says that the model of a project is turned off, and starts its agent once another model is picked', async () => {
    const project = generateProject({ model: OPUS.id, worktreePath: createTemporaryDirectory() });
    const devaim = await launchDevaim({ settings: { disabledProviderIds: ['anthropic'] }, userDataFiles: { 'projects.json': [project] } });
    after(() => devaim.close());
    await findSidebarProject(devaim, project.issue.title).click();
    const workspace = devaim.page.getByRole('region', { name: project.issue.title });
    const warningText = `${OPUS.id} is turned off. Pick another model, or turn Claude API back on in Settings.`;
    const pillWithWarning = workspace.getByRole('button', { name: /^Agent: /, description: warningText });
    await pillWithWarning.waitFor();
    const modelPicker = await openProjectModels(workspace);
    await workspace.getByText(warningText, { exact: true }).filter({ visible: true }).waitFor();
    const descriptionBefore = await readAccessibleDescription(modelPicker);
    await workspace
      .getByRole('tabpanel', { name: 'Agent' })
      .getByRole('status')
      .getByText(`Could not start: ${OPUS.id} is turned off. Pick another model.`)
      .waitFor();

    await modelPicker.selectOption('openai/gpt-5');

    await workspace.getByRole('tabpanel', { name: 'Agent' }).getByText('Looking at the code paths that send the invitations…').waitFor();
    const descriptionAfter = await readAccessibleDescription(modelPicker);
    assert.deepEqual(
      { descriptionBefore, descriptionAfter, pillsWithWarning: await pillWithWarning.count() },
      { descriptionBefore: warningText, descriptionAfter: undefined, pillsWithWarning: 0 },
    );
  });
});

function findProviderCard({ page }: DevaimSession, label: string) {
  return page.getByRole('article').filter({ has: page.getByRole('heading', { name: label, exact: true }) });
}

// The list first shows the models that the window knows, then those that OpenCode gives now.
async function listNewProjectModels(devaim: DevaimSession, awaitedModel = 'GPT-5'): Promise<string[]> {
  const modelSelect = await openNewProjectModels(devaim);
  await modelSelect.locator('option', { hasText: awaitedModel }).waitFor({ state: 'attached' });
  return modelSelect.locator('option').allTextContents();
}
