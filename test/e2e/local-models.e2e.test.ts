import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { FakeOllamaModel } from '#test-support/fake-services.ts';
import { readAccessibleDescription } from './support/accessibility-tree.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim, listShownConfirmations } from './support/launch-devaim.ts';
import { countMainProcessCalls } from './support/main-process-calls.ts';
import {
  chooseProjectType,
  confirmNewProject,
  findSidebarProject,
  openNewProjectModels,
  openProjectModels,
} from './support/project-steps.ts';
import { openSettingsSection, showSettingsSection } from './support/settings-steps.ts';
import { waitUntil } from './support/wait-until.ts';

const QWEN: FakeOllamaModel = {
  name: 'qwen3:4b',
  size: 2_500_000_000,
  modified_at: '2026-12-15T10:00:00Z',
  details: { parameter_size: '4B', quantization_level: 'Q4_K_M' },
};
const LLAMA: FakeOllamaModel = { name: 'llama3.2:3b', size: 2_019_000_000, modified_at: '2026-12-16T10:00:00Z' };
// A port nothing listens on: Ollama is installed but not running.
const STOPPED_OLLAMA_URL = 'http://127.0.0.1:9';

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
    assert.equal(await findNameInput(devaim).evaluate((input) => input === document.activeElement), true);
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

    const modelSelect = await openNewProjectModels(devaim, 'Bulk archive of board cards');
    await modelSelect.locator('optgroup[label="Claude subscription"] option', { hasText: 'Opus 5.5' }).waitFor({ state: 'attached' });
    const effortSelect = devaim.page.getByRole('dialog').getByRole('combobox', { name: 'Effort' });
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
    await chooseProjectType(devaim, { workTitle: 'Bulk archive of board cards', typeLabel: 'domain.projectTypes.feature.label' });
    await confirmNewProject(devaim);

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
    const pillWithWarning = workspace.getByRole('button', { name: /^Agent: /, description: warningText });
    await pillWithWarning.waitFor();
    const modelPicker = await openProjectModels(workspace);
    await workspace.getByText(warningText, { exact: true }).filter({ visible: true }).waitFor();
    const descriptionBefore = await readAccessibleDescription(modelPicker);
    await workspace
      .getByRole('tabpanel', { name: 'Agent' })
      .getByRole('status')
      .getByText('Could not start: ollama/qwen3:4b is not available. Pick another model.')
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

describe('Settings → Local models', () => {
  it('shows Ollama running with the models on this computer, and reads them again each time the section shows', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    devaim.services.ollamaModels.push(QWEN);
    await openSettingsSection(devaim, devaim.t('settings.localModels.title'));
    await findInstalledModel(devaim, QWEN.name).waitFor();
    const countReads = await countMainProcessCalls(devaim.app, 'fetchOllamaStatus');

    devaim.services.ollamaModels.push(LLAMA);
    await showSettingsSection(devaim, devaim.t('settings.appearance.title'));
    await showSettingsSection(devaim, devaim.t('settings.localModels.title'));
    await findInstalledModel(devaim, LLAMA.name).waitFor();

    assert.deepEqual(
      {
        reads: await countReads(),
        ollama: await findOllamaCard(devaim).ariaSnapshot(),
        models: await findInstalledList(devaim).ariaSnapshot(),
      },
      {
        reads: 1,
        ollama: [
          '- heading "Ollama" [level=3]',
          '- text: Running',
          '- switch "Use Ollama" [checked]',
          '- paragraph: Ollama answers on 127.0.0.1:11434.',
        ].join('\n'),
        models: [
          '- list "Models on this computer":',
          '  - listitem:',
          `    - text: ${QWEN.name} 4B · Q4_K_M · 2.5 GB`,
          '    - button "Delete"',
          '  - listitem:',
          `    - text: ${LLAMA.name} 2.0 GB`,
          '    - button "Delete"',
        ].join('\n'),
      },
    );
  });

  it('downloads a suggested model, lists it, and offers it to a new project', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, devaim.t('settings.localModels.title'));
    await devaim.page.getByText(devaim.t('settings.localModels.empty'), { exact: true }).waitFor();

    await devaim.page.getByRole('button', { name: LLAMA.name, exact: true }).click();
    const picked = await findNameInput(devaim).inputValue();
    await findDownloadButton(devaim).click();

    await devaim.page
      .getByRole('status')
      .filter({ hasText: devaim.t('settings.localModels.downloadDone', { name: LLAMA.name }) })
      .waitFor();
    await findInstalledModel(devaim, LLAMA.name).waitFor();
    const download = {
      snapshot: await findDownload(devaim, LLAMA.name).ariaSnapshot(),
      progress: await findDownload(devaim, LLAMA.name).getByRole('progressbar').getAttribute('aria-valuenow'),
    };
    const models = await listNewProjectModels(devaim, `${LLAMA.name} (local)`);
    assert.deepEqual(
      { picked, download, models },
      {
        picked: LLAMA.name,
        download: {
          snapshot: [
            `- group "Download of ${LLAMA.name}":`,
            `  - text: ${LLAMA.name} downloaded · 100%`,
            `  - progressbar "Download of ${LLAMA.name}"`,
          ].join('\n'),
          progress: '100',
        },
        models: ['OpenCode default', 'Claude Opus 5.5', `${LLAMA.name} (local)`, 'GPT-5'],
      },
    );
  });

  it('says why a download fails, and takes its row away', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, devaim.t('settings.localModels.title'));
    await devaim.page.getByText(devaim.t('settings.localModels.empty'), { exact: true }).waitFor();

    await findNameInput(devaim).fill('missing-model');
    await findDownloadButton(devaim).click();

    await devaim.page.getByRole('alert').filter({ hasText: 'pull model manifest: file does not exist' }).waitFor();
    assert.deepEqual(
      { downloads: await findDownload(devaim, 'missing-model').count(), models: await findInstalledList(devaim).count() },
      { downloads: 0, models: 0 },
    );
  });

  it('refuses a download while Ollama is not running, and starts Ollama in a terminal', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_OLLAMA_URL: STOPPED_OLLAMA_URL } });
    after(() => devaim.close());
    await openSettingsSection(devaim, devaim.t('settings.localModels.title'));
    await devaim.page.getByText(devaim.t('settings.localModels.startOllamaToList'), { exact: true }).waitFor();
    const stopped = await findOllamaCard(devaim).ariaSnapshot();

    await findNameInput(devaim).fill(QWEN.name);
    await findDownloadButton(devaim).click();
    await devaim.page
      .getByRole('alert')
      .filter({ hasText: devaim.t('settings.localModels.startOllamaFirst') })
      .waitFor();
    const countReads = await countMainProcessCalls(devaim.app, 'fetchOllamaStatus');
    await findOllamaCard(devaim)
      .getByRole('button', { name: devaim.t('settings.localModels.startOllama'), exact: true })
      .click();

    const terminal = devaim.page.getByRole('region', { name: devaim.t('shared.terminal.inlineLabel'), exact: true });
    await terminal.getByText(devaim.t('settings.localModels.ollamaStarted'), { exact: true }).waitFor();
    await waitUntil(async () => (await countReads()) >= 2);
    assert.equal(
      stopped,
      [
        '- heading "Ollama" [level=3]',
        '- text: Not running',
        '- button "Start Ollama"',
        '- switch "Use Ollama" [checked]',
        '- paragraph: Start Ollama to download and use models. It runs while devaim is open.',
      ].join('\n'),
    );
  });

  it('keeps a model when its deletion is not confirmed, and says why a deletion fails', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    devaim.services.ollamaModels.push(QWEN, LLAMA);
    await openSettingsSection(devaim, devaim.t('settings.localModels.title'));
    await findInstalledModel(devaim, LLAMA.name).waitFor();

    await answerNextConfirmation(devaim.app, false);
    await findInstalledModel(devaim, QWEN.name)
      .getByRole('button', { name: devaim.t('common.delete'), exact: true })
      .click();
    await waitUntil(async () => (await listShownConfirmations(devaim.app)).length === 1);
    const notConfirmed = {
      confirmations: await listShownConfirmations(devaim.app),
      isListed: await findInstalledModel(devaim, QWEN.name).isVisible(),
    };
    devaim.services.ollamaModels.splice(1, 1);
    await answerNextConfirmation(devaim.app, true);
    await findInstalledModel(devaim, LLAMA.name)
      .getByRole('button', { name: devaim.t('common.delete'), exact: true })
      .click();

    await devaim.page
      .getByRole('alert')
      .filter({ hasText: `model '${LLAMA.name}' not found` })
      .waitFor();
    assert.deepEqual(
      { notConfirmed, alert: await devaim.page.getByRole('alert').filter({ hasText: LLAMA.name }).innerText() },
      {
        notConfirmed: {
          confirmations: [
            {
              message: devaim.t('settings.localModels.deleteConfirm', { name: QWEN.name }),
              detail: devaim.t('settings.localModels.deleteDetails'),
              buttons: [devaim.t('settings.localModels.deleteModel'), devaim.t('common.cancel')],
            },
          ],
          isListed: true,
        },
        alert: `Ollama answered 404: {"error":"model '${LLAMA.name}' not found"}`,
      },
    );
  });

  it('turns Ollama on: drops its Off pill, and offers its models to a new project', async () => {
    const devaim = await launchDevaim({ settings: { disabledProviderIds: ['ollama'] } });
    after(() => devaim.close());
    devaim.services.ollamaModels.push(QWEN);
    await openSettingsSection(devaim, devaim.t('settings.localModels.title'));
    await findInstalledModel(devaim, QWEN.name).waitFor();
    const whileOff = await findOllamaCard(devaim).ariaSnapshot();

    await findOllamaSwitch(devaim).click();

    await findOllamaCard(devaim).getByText(devaim.t('settings.providers.off'), { exact: true }).waitFor({ state: 'detached' });
    await waitUntil(() => readSettings(devaim).disabledProviderIds?.length === 0);
    const isFocused = await findOllamaSwitch(devaim).evaluate((element) => element === document.activeElement);
    const isChecked = await findOllamaSwitch(devaim).isChecked();
    const models = await listNewProjectModels(devaim, `${QWEN.name} (local)`);
    assert.deepEqual(
      { whileOff, isFocused, isChecked, models },
      {
        whileOff: [
          '- heading "Ollama" [level=3]',
          '- text: Running Off',
          '- switch "Use Ollama"',
          '- paragraph: Ollama answers on 127.0.0.1:11434.',
        ].join('\n'),
        isFocused: true,
        isChecked: true,
        models: ['OpenCode default', 'Claude Opus 5.5', `${QWEN.name} (local)`, 'GPT-5'],
      },
    );
  });

  it('turns the Ollama switch back and says why when it cannot be saved', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, devaim.t('settings.localModels.title'));
    await findOllamaCard(devaim).getByText(devaim.t('common.running'), { exact: true }).waitFor();
    const userData = path.join(devaim.rootPath, 'user-data');

    fs.chmodSync(userData, 0o555);
    try {
      await findOllamaSwitch(devaim).click();
      await devaim.page
        .getByRole('alert')
        .filter({ hasText: /^EACCES: permission denied/ })
        .waitFor();
    } finally {
      fs.chmodSync(userData, 0o755);
    }

    assert.deepEqual(
      {
        isChecked: await findOllamaSwitch(devaim).isChecked(),
        isFocused: await findOllamaSwitch(devaim).evaluate((element) => element === document.activeElement),
        isOffShown: await findOllamaCard(devaim).getByText(devaim.t('settings.providers.off'), { exact: true }).isVisible(),
        disabled: readSettings(devaim).disabledProviderIds,
      },
      { isChecked: true, isFocused: true, isOffShown: false, disabled: undefined },
    );
  });
});

function findOllamaCard({ page }: DevaimSession) {
  return page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Ollama', exact: true, level: 3 }) })
    .filter({ hasNot: page.getByRole('heading', { level: 2 }) });
}

function findOllamaSwitch(devaim: DevaimSession) {
  return devaim.page.getByRole('switch', { name: devaim.t('settings.providers.useProvider', { provider: 'Ollama' }), exact: true });
}

function findNameInput(devaim: DevaimSession) {
  return devaim.page.getByLabel(devaim.t('settings.localModels.modelToDownload'), { exact: true });
}

function findDownloadButton(devaim: DevaimSession) {
  return devaim.page.getByRole('button', { name: devaim.t('settings.localModels.download'), exact: true });
}

function findDownload(devaim: DevaimSession, name: string) {
  return devaim.page.getByRole('group', { name: devaim.t('settings.localModels.downloadLabel', { name }), exact: true });
}

function findInstalledList(devaim: DevaimSession) {
  return devaim.page.getByRole('list', { name: devaim.t('settings.localModels.installedModels'), exact: true });
}

function findInstalledModel(devaim: DevaimSession, name: string) {
  return findInstalledList(devaim).getByRole('listitem').filter({ hasText: name });
}

// The models the model picker of a new project offers, once it offers the given one.
async function listNewProjectModels(devaim: DevaimSession, expected: string): Promise<string[]> {
  const modelSelect = await openNewProjectModels(devaim);
  await modelSelect.locator('option', { hasText: expected }).waitFor({ state: 'attached' });
  return modelSelect.locator('option').allTextContents();
}

function readSettings(devaim: DevaimSession): { disabledProviderIds?: string[] } {
  return JSON.parse(fs.readFileSync(path.join(devaim.rootPath, 'user-data', 'settings.json'), 'utf8')) as {
    disabledProviderIds?: string[];
  };
}
