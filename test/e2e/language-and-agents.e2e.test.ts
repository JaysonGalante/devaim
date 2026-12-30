import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Settings } from '#shared/contract';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { text } from '#shared/i18n/text.ts';
import { readAccessibleDescription } from './support/accessibility-tree.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim } from './support/launch-devaim.ts';
import { openSettingsSection } from './support/settings-steps.ts';

type AgentSettings = Pick<
  Settings,
  'appLanguage' | 'agentLanguage' | 'defaultModel' | 'defaultVariant' | 'defaultAutoMode' | 'areAgentStepsShown'
>;

describe('Settings → Language and agents', () => {
  it('shows the saved languages, default model, effort and auto mode, saves what the user chooses, and shows it when the section opens again', async () => {
    const devaim = await launchDevaim({
      settings: { agentLanguage: 'French', defaultModel: 'openai/gpt-5', defaultVariant: 'low', defaultAutoMode: false },
    });
    after(() => devaim.close());
    await openLanguageAndAgents(devaim);
    await waitForListedModel(devaim, 'GPT-5');
    const shown = await readForm(devaim);

    await findAgentLanguage(devaim).selectOption('Spanish');
    await findModel(devaim).selectOption('anthropic/claude-opus-5-5');
    const afterModelChange = await readForm(devaim);
    await findEffort(devaim).selectOption('max');
    await findAutoMode(devaim).check();
    await findSteps(devaim).uncheck();
    await findSaveButton(devaim).click();
    await devaim.page.getByText(devaim.t('settings.agents.saved'), { exact: true }).waitFor();
    const stored = readStoredSettings(devaim);
    await openSettingsSection(devaim, devaim.t('settings.appearance.title'));
    await openLanguageAndAgents(devaim);

    assert.deepEqual(
      { shown, afterModelChange, stored, shownAgain: await readForm(devaim) },
      {
        shown: {
          appLanguage: 'en',
          agentLanguage: 'French',
          model: 'openai/gpt-5',
          effort: 'low',
          efforts: ['Default', 'Low', 'Medium', 'High'],
          isEffortOff: false,
          isAutoModeOn: false,
          areStepsShown: true,
        },
        afterModelChange: {
          appLanguage: 'en',
          agentLanguage: 'Spanish',
          model: 'anthropic/claude-opus-5-5',
          effort: '',
          efforts: ['Default', 'High', 'Max'],
          isEffortOff: false,
          isAutoModeOn: false,
          areStepsShown: true,
        },
        stored: {
          appLanguage: 'en',
          agentLanguage: 'Spanish',
          defaultModel: 'anthropic/claude-opus-5-5',
          defaultVariant: 'max',
          defaultAutoMode: true,
          areAgentStepsShown: false,
        },
        shownAgain: {
          appLanguage: 'en',
          agentLanguage: 'Spanish',
          model: 'anthropic/claude-opus-5-5',
          effort: 'max',
          efforts: ['Default', 'High', 'Max'],
          isEffortOff: false,
          isAutoModeOn: true,
          areStepsShown: false,
        },
      },
    );
  });

  it('reloads the window in the language of the app the user saves', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openLanguageAndAgents(devaim);

    await findAppLanguage(devaim).selectOption('fr');
    await findSaveButton(devaim).click();

    const inFrench = createTextRenderer('fr');
    await devaim.page
      .getByRole('complementary')
      .getByRole('button', { name: inFrench(text('common.settings')), exact: true })
      .waitFor();
    assert.deepEqual(
      { lang: await devaim.page.evaluate(() => document.documentElement.lang), appLanguage: readStoredSettings(devaim).appLanguage },
      { lang: 'fr', appLanguage: 'fr' },
    );
  });

  it('says why the settings could not be saved, keeps what the user chose, and saves it on the next try', async () => {
    const devaim = await launchDevaim({ settings: { agentLanguage: 'French' } });
    after(() => devaim.close());
    await openLanguageAndAgents(devaim);
    const userDataPath = path.join(devaim.rootPath, 'user-data');

    fs.chmodSync(userDataPath, 0o555);
    try {
      await findAgentLanguage(devaim).selectOption('Spanish');
      await findSaveButton(devaim).click();
      await devaim.page.getByText(/^EACCES: permission denied/).waitFor();
    } finally {
      fs.chmodSync(userDataPath, 0o755);
    }
    const afterFailure = { shown: await findAgentLanguage(devaim).inputValue(), stored: readStoredSettings(devaim).agentLanguage };
    await findSaveButton(devaim).click();
    await devaim.page.getByText(devaim.t('settings.agents.saved'), { exact: true }).waitFor();

    assert.deepEqual(
      { afterFailure, storedAfterRetry: readStoredSettings(devaim).agentLanguage },
      { afterFailure: { shown: 'Spanish', stored: 'French' }, storedAfterRetry: 'Spanish' },
    );
  });

  it('shows the effort and auto mode that an import from Claude Code sets after it was opened, and saving keeps them', async () => {
    const devaim = await launchDevaim({ settings: { defaultModel: 'openai/gpt-5' } });
    after(() => devaim.close());
    const claudePath = path.join(devaim.rootPath, 'home', '.claude');
    fs.mkdirSync(claudePath, { recursive: true });
    fs.writeFileSync(path.join(claudePath, 'settings.json'), JSON.stringify({ effortLevel: 'high', autoMode: true }));
    await openLanguageAndAgents(devaim);
    await waitForListedModel(devaim, 'GPT-5');
    const beforeImport = await readForm(devaim);

    await openSettingsSection(devaim, devaim.t('settings.import.title'));
    await answerNextConfirmation(devaim.app, true);
    await devaim.page.getByRole('button', { name: devaim.t('settings.import.importSelected'), exact: true }).click();
    await devaim.page.getByRole('heading', { name: devaim.t('settings.import.done'), exact: true }).waitFor();
    await openLanguageAndAgents(devaim);
    const afterImport = await readForm(devaim);
    await findAgentLanguage(devaim).selectOption('Spanish');
    await findSaveButton(devaim).click();
    await devaim.page.getByText(devaim.t('settings.agents.saved'), { exact: true }).waitFor();

    assert.deepEqual(
      {
        beforeImport: { effort: beforeImport.effort, isAutoModeOn: beforeImport.isAutoModeOn },
        afterImport: { effort: afterImport.effort, isAutoModeOn: afterImport.isAutoModeOn },
        stored: readStoredSettings(devaim),
      },
      {
        beforeImport: { effort: '', isAutoModeOn: false },
        afterImport: { effort: 'high', isAutoModeOn: true },
        stored: {
          appLanguage: 'en',
          agentLanguage: 'Spanish',
          defaultModel: 'openai/gpt-5',
          defaultVariant: 'high',
          defaultAutoMode: true,
          areAgentStepsShown: true,
        },
      },
    );
  });

  it('warns that the saved default model is not available, until the user picks a listed one', async () => {
    const devaim = await launchDevaim({ settings: { defaultModel: 'openai/gpt-4o', defaultVariant: 'high' } });
    after(() => devaim.close());
    await openLanguageAndAgents(devaim);
    const warning = devaim.t('shared.modelPicker.unavailable', { model: 'openai/gpt-4o' });
    await devaim.page.getByText(warning, { exact: true }).waitFor();
    const unavailable = {
      ...(await readForm(devaim)),
      option: await readSelectedOption(devaim),
      description: await readAccessibleDescription(findModel(devaim)),
    };

    await findModel(devaim).selectOption('openai/gpt-5');

    assert.deepEqual(
      {
        unavailable,
        listed: {
          ...(await readForm(devaim)),
          option: await readSelectedOption(devaim),
          description: await readAccessibleDescription(findModel(devaim)),
          isWarningShown: await devaim.page.getByText(warning, { exact: true }).isVisible(),
        },
      },
      {
        unavailable: {
          appLanguage: 'en',
          agentLanguage: '',
          model: 'openai/gpt-4o',
          effort: 'high',
          efforts: ['Default', 'High'],
          isEffortOff: false,
          isAutoModeOn: false,
          areStepsShown: true,
          option: devaim.t('shared.modelPicker.notListed', { model: 'openai/gpt-4o' }),
          description: warning,
        },
        listed: {
          appLanguage: 'en',
          agentLanguage: '',
          model: 'openai/gpt-5',
          effort: 'high',
          efforts: ['Default', 'Low', 'Medium', 'High'],
          isEffortOff: false,
          isAutoModeOn: false,
          areStepsShown: true,
          option: 'GPT-5',
          description: undefined,
          isWarningShown: false,
        },
      },
    );
  });
});

async function openLanguageAndAgents(devaim: DevaimSession): Promise<void> {
  await openSettingsSection(devaim, devaim.t('settings.agents.title'));
}

// The section draws the saved model before OpenCode lists the models: wait for its listed name.
async function waitForListedModel(devaim: DevaimSession, name: string): Promise<void> {
  await findModel(devaim).getByRole('option', { name, exact: true }).waitFor({ state: 'attached' });
}

function findAppLanguage({ page, t }: DevaimSession) {
  return page.getByRole('combobox', { name: t('settings.agents.appLanguage'), exact: true });
}

function findAgentLanguage({ page, t }: DevaimSession) {
  return page.getByRole('combobox', { name: t('settings.agents.agentLanguage'), exact: true });
}

function findModel({ page, t }: DevaimSession) {
  return page.getByRole('combobox', { name: t('shared.modelPicker.model'), exact: true });
}

function findEffort({ page, t }: DevaimSession) {
  return page.getByRole('combobox', { name: t('shared.modelPicker.effort'), exact: true });
}

function findAutoMode({ page, t }: DevaimSession) {
  return page.getByRole('checkbox', { name: t('settings.agents.autoMode'), exact: true });
}

function findSteps({ page, t }: DevaimSession) {
  return page.getByRole('checkbox', { name: t('settings.agents.steps'), exact: true });
}

function findSaveButton({ page, t }: DevaimSession) {
  return page.getByRole('button', { name: t('common.save'), exact: true });
}

async function readForm(devaim: DevaimSession) {
  return {
    appLanguage: await findAppLanguage(devaim).inputValue(),
    agentLanguage: await findAgentLanguage(devaim).inputValue(),
    model: await findModel(devaim).inputValue(),
    effort: await findEffort(devaim).inputValue(),
    efforts: await findEffort(devaim).getByRole('option').allTextContents(),
    isEffortOff: await findEffort(devaim).isDisabled(),
    isAutoModeOn: await findAutoMode(devaim).isChecked(),
    areStepsShown: await findSteps(devaim).isChecked(),
  };
}

function readSelectedOption(devaim: DevaimSession): Promise<string> {
  return findModel(devaim).evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.text ?? '');
}

function readStoredSettings(devaim: DevaimSession): AgentSettings {
  const settings = JSON.parse(fs.readFileSync(path.join(devaim.rootPath, 'user-data', 'settings.json'), 'utf8')) as Partial<Settings>;
  return {
    appLanguage: settings.appLanguage ?? 'en',
    agentLanguage: settings.agentLanguage ?? '',
    defaultModel: settings.defaultModel ?? null,
    defaultVariant: settings.defaultVariant ?? null,
    defaultAutoMode: settings.defaultAutoMode ?? false,
    areAgentStepsShown: settings.areAgentStepsShown ?? true,
  };
}
