import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { writeSettings } from '#renderer/settings/index.ts';
import type { ModelList, Settings, SettingsChanges } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import LanguageAndAgentsView from './LanguageAndAgentsView.vue';

const GPT = generateModelInfo({ id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: ['low', 'medium', 'high'] });
const OPUS = generateModelInfo({
  id: 'anthropic/claude-opus-5-5',
  name: 'Claude Opus 5.5',
  providerId: 'anthropic',
  variants: ['high', 'max'],
});
const LISTED = generateModelList({ models: [OPUS, GPT] });
const SAVED = generateSettings({ agentLanguage: 'French', defaultModel: 'openai/gpt-5', defaultVariant: 'low', defaultAutoMode: false });

function readForm() {
  return {
    appLanguage: screen.getByRole<HTMLSelectElement>('combobox', { name: 'Language of the app' }).value,
    agentLanguage: screen.getByRole<HTMLSelectElement>('combobox', { name: 'Language of the agents' }).value,
    model: screen.getByRole<HTMLSelectElement>('combobox', { name: 'Model' }).value,
    effort: screen.getByRole<HTMLSelectElement>('combobox', { name: 'Effort' }).value,
    isAutoModeOn: screen.getByRole<HTMLInputElement>('checkbox', { name: 'Turn on auto mode in new projects' }).checked,
    areStepsShown: screen.getByRole<HTMLInputElement>('checkbox', { name: "Show the steps of the agent's work" }).checked,
  };
}

async function showSection({
  settings = SAVED,
  updateSettings = (changes: SettingsChanges) => Promise.resolve<Settings>({ ...settings, ...changes }),
}: { settings?: Settings; updateSettings?: (changes: SettingsChanges) => Promise<Settings> } = {}) {
  const devaim = createFakeDevaim({ listModels: () => Promise.resolve(LISTED), updateSettings: vi.fn(updateSettings) });
  const app = createScreenApp({ devaim });
  writeSettings(app.data.queryClient, settings);
  const shown = await app.mountScreen(LanguageAndAgentsView, {});
  await screen.findByRole('option', { name: 'GPT-5' });
  return { app, devaim, ...shown };
}

describe('LanguageAndAgentsView', () => {
  it('draws nothing until the settings are read, then the saved settings, and the models once the main process lists them', async () => {
    const { call: fetchSettings, answers: settingsAnswers } = answerWhenTold<[], Settings>();
    const { call: listModels, answers: modelAnswers } = answerWhenTold<[], ModelList>();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchSettings, listModels }), language: 'fr' });
    const { host } = await app.mountScreen(LanguageAndAgentsView, {});
    const textBefore = host.textContent;

    settingsAnswers[0]?.resolve(SAVED);
    const model = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Modèle' });
    const beforeListing = [...model.options].map((option) => option.textContent);
    modelAnswers[0]?.resolve(LISTED);

    await vi.waitFor(() => {
      expect([...model.options].map((option) => option.textContent)).toEqual(['Par défaut (OpenCode)', 'Claude Opus 5.5', 'GPT-5']);
    });
    expect({ textBefore, beforeListing }).toEqual({ textBefore: '', beforeListing: ['Par défaut (OpenCode)', 'openai/gpt-5 (non listé)'] });
  });

  it('saves the values the user picks, says they are saved, and shows the settings saved', async () => {
    const { devaim } = await showSection();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language of the agents' }), 'Spanish');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Model' }), 'Claude Opus 5.5');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Effort' }), 'Max');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Turn on auto mode in new projects' }));
    await userEvent.click(screen.getByRole('checkbox', { name: "Show the steps of the agent's work" }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await screen.findByText('Saved. It applies to agents started from now on.');
    expect({ sent: devaim.updateSettings.mock.calls, form: readForm() }).toEqual({
      sent: [
        [
          {
            appLanguage: 'en',
            agentLanguage: 'Spanish',
            defaultAutoMode: true,
            areAgentStepsShown: false,
            defaultModel: 'anthropic/claude-opus-5-5',
            defaultVariant: 'max',
            quickPromptAgent: null,
            quickPromptAutoMode: false,
          },
        ],
      ],
      form: {
        appLanguage: 'en',
        agentLanguage: 'Spanish',
        model: 'anthropic/claude-opus-5-5',
        effort: 'max',
        isAutoModeOn: true,
        areStepsShown: false,
      },
    });
  });

  it('shows the defaults that an import changes while it is shown, keeps what the user changed, and saves both', async () => {
    const { app, devaim } = await showSection();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language of the agents' }), 'Spanish');

    app.devaim.emit('settingsUpdated', { ...SAVED, defaultVariant: 'high', defaultAutoMode: true });
    await vi.waitFor(() => {
      expect(readForm().isAutoModeOn).toBe(true);
    });
    const afterImport = readForm();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await vi.waitFor(() => {
      expect(devaim.updateSettings.mock.calls).toEqual([
        [
          {
            appLanguage: 'en',
            agentLanguage: 'Spanish',
            defaultAutoMode: true,
            areAgentStepsShown: true,
            defaultModel: 'openai/gpt-5',
            defaultVariant: 'high',
            quickPromptAgent: null,
            quickPromptAutoMode: false,
          },
        ],
      ]);
    });
    expect(afterImport).toEqual({
      appLanguage: 'en',
      agentLanguage: 'Spanish',
      model: 'openai/gpt-5',
      effort: 'high',
      isAutoModeOn: true,
      areStepsShown: true,
    });
  });

  it('keeps a default model OpenCode does not list in the list while the user picks another model and effort, until they are saved', async () => {
    await showSection({ settings: { ...SAVED, defaultModel: 'openai/gpt-4o', defaultVariant: null } });
    const model = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Model' });
    const readModels = () => [...model.options].map((option) => option.textContent);

    await userEvent.selectOptions(model, 'GPT-5');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Effort' }), 'High');
    const beforeSave = readModels();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Saved. It applies to agents started from now on.');

    expect({ beforeSave, afterSave: readModels() }).toEqual({
      beforeSave: ['OpenCode default', 'openai/gpt-4o (not listed)', 'Claude Opus 5.5', 'GPT-5'],
      afterSave: ['OpenCode default', 'Claude Opus 5.5', 'GPT-5'],
    });
  });

  it('says why the settings could not be saved, and keeps what the user picked', async () => {
    await showSection({ updateSettings: () => Promise.reject(new UserFacingError('errors.settings.keychainUnavailable')) });

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language of the agents' }), 'Spanish');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await vi.waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe('The system keychain is not available: secrets cannot be saved.');
    });
    expect(readForm().agentLanguage).toBe('Spanish');
  });

  it('has no accessibility violations', async () => {
    const { host } = await showSection();

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
