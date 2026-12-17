import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { readAccessibleDescription } from './support/accessibility-tree.ts';
import { answerNextConfirmation, launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from './support/project-steps.ts';
import { openSettingsSection } from './support/settings-steps.ts';

const CLAUDE_AGENT_SIGN_IN = {
  id: 'claude-agent',
  name: 'Claude Agent',
  connections: [{ type: 'credential', id: 'cred_claude', label: 'Claude Agent', method: 'external' }],
};

describe('local models', () => {
  it('cancels the download of a model with a click, even after a second Download', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Local models');
    await devaim.page.getByLabel('Model to download').fill('demo-slow-model');
    const download = devaim.page.getByRole('button', { name: 'Download', exact: true });
    await download.click();
    const downloadRow = devaim.page.getByRole('group', { name: 'Download of demo-slow-model' });
    await downloadRow.getByText(/pulling layer · \d+%/).waitFor();
    await download.click();
    await devaim.page.getByRole('alert').getByText('demo-slow-model is already downloading.').waitFor();

    await downloadRow.getByRole('button', { name: 'Cancel the download of demo-slow-model' }).click();

    await downloadRow.waitFor({ state: 'detached' });
    await devaim.page.getByRole('status').getByText('The download of demo-slow-model is cancelled.').waitFor();
    const focusedId = await devaim.page.evaluate(() => document.activeElement?.id);
    assert.equal(focusedId, 'ollama-model');
  });

  it('keeps other providers default model, drops unsupported xhigh effort, and starts a new project on claude-agent/opus after deleting an Ollama model', async () => {
    const accountsPath = path.join(createTemporaryDirectory(), 'opencode-accounts.json');
    fs.writeFileSync(accountsPath, JSON.stringify([CLAUDE_AGENT_SIGN_IN]));
    const devaim = await launchDevaim({
      claudeCode: 'signed-in',
      settings: {
        defaultModel: 'claude-agent/opus',
        defaultVariant: 'xhigh',
        areFreeModelsEnabled: false,
      },
      environment: {
        DEVAIM_FAKE_OPENCODE_ACCOUNTS: accountsPath,
        DEVAIM_FAKE_OPENCODE_FREE_MODELS: '1',
        DEVAIM_FAKE_OPENCODE_DESCRIBE_LAUNCH: '1',
      },
    });
    after(() => devaim.close());
    devaim.services.ollamaModels.push({
      name: 'qwen3:4b',
      size: 2_500_000_000,
      modified_at: '2026-12-15T10:00:00Z',
      details: { parameter_size: '4B', quantization_level: 'Q4_K_M' },
    });

    await openSettingsSection(devaim, 'Local models');
    const row = devaim.page.getByRole('list', { name: 'Models on this computer' }).getByRole('listitem').filter({ hasText: 'qwen3:4b' });
    await row.waitFor();
    await answerNextConfirmation(devaim.app, true);
    await row.getByRole('button', { name: 'Delete', exact: true }).click();
    await row.waitFor({ state: 'detached' });

    await startNewProject(devaim);
    const dialog = devaim.page.getByRole('dialog');
    const modelSelect = dialog.getByRole('combobox', { name: 'Model' });
    await modelSelect.locator('optgroup[label="Claude subscription"] option', { hasText: 'Opus 5.5' }).waitFor({ state: 'attached' });
    const effortSelect = dialog.getByRole('combobox', { name: 'Effort' });
    await effortSelect.locator('option', { hasText: 'High' }).waitFor({ state: 'attached' });

    assert.deepEqual(
      {
        selectedModel: await modelSelect.inputValue(),
        selectedEffort: await effortSelect.inputValue(),
        offeredEfforts: await effortSelect.locator('option').allTextContents(),
      },
      {
        selectedModel: 'claude-agent/opus',
        selectedEffort: '',
        offeredEfforts: ['Default', 'Low', 'Medium', 'High', 'Max'],
      },
    );

    await effortSelect.selectOption('high');
    await createProjectFromAssignedIssue(devaim, {
      issueTitle: 'Bulk unlock of path steps',
      typeLabel: 'domain.projectTypes.feature.label',
    });

    const agent = devaim.page.getByRole('tabpanel', { name: 'Agent' });
    await agent.getByText('Model: claude-agent/opus#high', { exact: true }).waitFor();
  });

  it('refuses to start the agent when its saved Ollama model was deleted, and starts once another model is picked', async () => {
    const project = generateProject({ model: 'ollama/qwen3:4b', variant: null, worktreePath: createTemporaryDirectory() });
    const devaim = await launchDevaim({ userDataFiles: { 'projects.json': [project] } });
    after(() => devaim.close());

    await findSidebarProject(devaim, project.issue.title).click();
    const workspace = devaim.page.getByRole('region', { name: project.issue.title });
    const warningText = 'ollama/qwen3:4b is not available. Pick another model.';
    await workspace.getByText(warningText, { exact: true }).waitFor();
    const modelPicker = workspace.getByRole('combobox', { name: 'Model' });
    const descriptionBefore = await readAccessibleDescription(modelPicker);
    await workspace
      .getByRole('tabpanel', { name: 'Agent' })
      .getByRole('status')
      .getByText('Could not start: ollama/qwen3:4b is not available. Pick another model.')
      .waitFor();

    await modelPicker.selectOption('openai/gpt-5');

    await workspace.getByRole('tabpanel', { name: 'Agent' }).getByText('Looking at the code paths that send the invitations…').waitFor();
    const descriptionAfter = await readAccessibleDescription(modelPicker);
    assert.deepEqual({ descriptionBefore, descriptionAfter }, { descriptionBefore: warningText, descriptionAfter: undefined });
  });
});
