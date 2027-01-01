import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { writeSettings } from '#renderer/settings/index.ts';
import type { ModelList, Settings, SettingsChanges } from '#shared/contract';
import { UserFacingError, describeError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { NO_MODELS } from '../domain/model-choices.ts';
import { modelsQuery } from './queries.ts';
import { useLanguageAndAgents } from './use-language-and-agents.ts';

const GPT = generateModelInfo({ id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: ['low', 'medium', 'high'] });
const OPUS = generateModelInfo({
  id: 'anthropic/claude-opus-5-5',
  name: 'Claude Opus 5.5',
  providerId: 'anthropic',
  variants: ['high', 'max'],
});
const LISTED = generateModelList({ models: [GPT, OPUS] });
const SAVED = generateSettings({ agentLanguage: 'French', defaultModel: 'openai/gpt-5', defaultVariant: 'low', defaultAutoMode: false });
const SAVED_TEXT = text('settings.agents.saved');

async function setUp({
  settings = SAVED,
  listModels = () => Promise.resolve(LISTED),
  updateSettings = (changes: SettingsChanges) => Promise.resolve<Settings>({ ...settings, ...changes }),
  language = 'en' as const,
}: {
  settings?: Settings;
  listModels?: () => Promise<ModelList>;
  updateSettings?: (changes: SettingsChanges) => Promise<Settings>;
  language?: 'en' | 'fr';
} = {}) {
  const devaim = createFakeDevaim({ listModels: vi.fn(listModels), updateSettings: vi.fn(updateSettings) });
  const app = createScreenApp({ devaim, language });
  writeSettings(app.data.queryClient, settings);
  const form = await app.mountComposable(() => useLanguageAndAgents());
  return { app, devaim, form };
}

function readForm(form: Awaited<ReturnType<typeof setUp>>['form']) {
  return {
    appLanguage: form.appLanguage.value,
    agentLanguage: form.agentLanguage.value,
    model: form.model.value,
    isAutoModeOn: form.isAutoModeOn.value,
    areStepsShown: form.areStepsShown.value,
  };
}

function stubReload() {
  const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => undefined);
  onTestFinished(() => {
    reload.mockRestore();
  });
  return reload;
}

describe('useLanguageAndAgents', () => {
  it('gives the language of the window and the saved settings, and no models until the main process lists them', async () => {
    const { call: listModels, answers } = answerWhenTold<[], ModelList>();
    const { form } = await setUp({ listModels, language: 'fr' });
    const beforeListing = { form: readForm(form), modelList: form.modelList.value, status: form.status.value };

    answers[0]?.resolve(LISTED);

    await vi.waitFor(() => {
      expect(form.modelList.value).toEqual(LISTED);
    });
    expect(beforeListing).toEqual({
      form: {
        appLanguage: 'fr',
        agentLanguage: 'French',
        model: { model: 'openai/gpt-5', variant: 'low' },
        isAutoModeOn: false,
        areStepsShown: true,
      },
      modelList: NO_MODELS,
      status: null,
    });
  });

  it('shows no models when the main process cannot list them', async () => {
    const { form } = await setUp({ listModels: () => Promise.reject(new Error('OpenCode is not installed')) });

    await vi.waitFor(() => {
      expect(form.modelList.value).toBe(NO_MODELS);
    });
  });

  it('follows each setting that another screen or the main process changes, until the user changes it', async () => {
    const { app, form } = await setUp();

    form.agentLanguage.value = 'Spanish';
    writeSettings(app.data.queryClient, {
      ...SAVED,
      agentLanguage: 'German',
      defaultVariant: 'high',
      defaultAutoMode: true,
      areAgentStepsShown: false,
    });

    expect(readForm(form)).toEqual({
      appLanguage: 'en',
      agentLanguage: 'Spanish',
      model: { model: 'openai/gpt-5', variant: 'high' },
      isAutoModeOn: true,
      areStepsShown: false,
    });
  });

  it('keeps the model and the effort the user picked together, when the settings change the effort', async () => {
    const { app, form } = await setUp();

    form.model.value = { model: 'anthropic/claude-opus-5-5', variant: null };
    writeSettings(app.data.queryClient, { ...SAVED, defaultVariant: 'high' });

    expect(form.model.value).toEqual({ model: 'anthropic/claude-opus-5-5', variant: null });
  });

  it('saves the six values shown, without an effort the listed model does not offer, says so, then follows the settings again', async () => {
    const settings = { ...SAVED, defaultModel: 'anthropic/claude-opus-5-5', defaultVariant: 'low' };
    const { app, devaim, form } = await setUp({ settings });
    await vi.waitFor(() => {
      expect(form.modelList.value).toEqual(LISTED);
    });
    form.agentLanguage.value = 'Spanish';
    form.isAutoModeOn.value = true;
    form.areStepsShown.value = false;

    form.save();

    await vi.waitFor(() => {
      expect(form.status.value).toEqual(SAVED_TEXT);
    });
    writeSettings(app.data.queryClient, { ...settings, agentLanguage: 'Dutch', defaultAutoMode: false, defaultVariant: 'max' });
    expect({ sent: devaim.updateSettings.mock.calls, form: readForm(form) }).toEqual({
      sent: [
        [
          {
            appLanguage: 'en',
            agentLanguage: 'Spanish',
            defaultAutoMode: true,
            areAgentStepsShown: false,
            defaultModel: 'anthropic/claude-opus-5-5',
            defaultVariant: null,
            quickPromptAgent: null,
            quickPromptAutoMode: false,
          },
        ],
      ],
      form: {
        appLanguage: 'en',
        agentLanguage: 'Dutch',
        model: { model: 'anthropic/claude-opus-5-5', variant: 'max' },
        isAutoModeOn: false,
        areStepsShown: true,
      },
    });
  });

  it('saves the effort as it is while the main process has not listed the models', async () => {
    const { call: listModels } = answerWhenTold<[], ModelList>();
    const { devaim, form } = await setUp({
      listModels,
      settings: { ...SAVED, defaultModel: 'anthropic/claude-opus-5-5', defaultVariant: 'low' },
    });

    form.save();

    await vi.waitFor(() => {
      expect(devaim.updateSettings.mock.calls).toEqual([
        [
          {
            appLanguage: 'en',
            agentLanguage: 'French',
            defaultAutoMode: false,
            areAgentStepsShown: true,
            defaultModel: 'anthropic/claude-opus-5-5',
            defaultVariant: 'low',
            quickPromptAgent: null,
            quickPromptAutoMode: false,
          },
        ],
      ]);
    });
  });

  it('keeps a change the user makes while the save runs', async () => {
    const { call: updateSettings, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const { form } = await setUp({ updateSettings });
    form.agentLanguage.value = 'Spanish';
    form.save();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });

    form.agentLanguage.value = 'Italian';
    answers[0]?.resolve({ ...SAVED, agentLanguage: 'Spanish' });

    await vi.waitFor(() => {
      expect(form.status.value).toEqual(SAVED_TEXT);
    });
    expect(form.agentLanguage.value).toBe('Italian');
  });

  it('says why the save failed and keeps what the user chose, until the next save succeeds', async () => {
    const error = new UserFacingError('errors.settings.keychainUnavailable');
    const updateSettings = vi
      .fn<(changes: SettingsChanges) => Promise<Settings>>()
      .mockRejectedValueOnce(error)
      .mockImplementationOnce((changes) => Promise.resolve({ ...SAVED, ...changes }));
    const { form } = await setUp({ updateSettings });
    form.agentLanguage.value = 'Spanish';

    form.save();
    await vi.waitFor(() => {
      expect(form.status.value).toEqual(describeError(error));
    });
    const afterFailure = form.agentLanguage.value;
    form.save();

    await vi.waitFor(() => {
      expect(form.status.value).toEqual(SAVED_TEXT);
    });
    expect({ afterFailure, sent: updateSettings.mock.calls.map(([changes]) => changes.agentLanguage) }).toEqual({
      afterFailure: 'Spanish',
      sent: ['Spanish', 'Spanish'],
    });
  });

  it('follows the default model again once the model the user picked is saved', async () => {
    const { app, form } = await setUp();
    form.model.value = { model: 'anthropic/claude-opus-5-5', variant: 'high' };

    form.save();
    await vi.waitFor(() => {
      expect(form.status.value).toEqual(SAVED_TEXT);
    });
    writeSettings(app.data.queryClient, { ...SAVED, defaultModel: 'anthropic/claude-opus-5-5', defaultVariant: 'max' });

    expect(form.model.value).toEqual({ model: 'anthropic/claude-opus-5-5', variant: 'max' });
  });

  it.each([
    { label: 'keeps another model the user picks while the save runs', picked: { model: 'openai/gpt-5', variant: 'medium' }, kept: true },
    {
      label: 'keeps another effort of the model the save sends',
      picked: { model: 'anthropic/claude-opus-5-5', variant: null },
      kept: true,
    },
    {
      label: 'follows the settings after a save when the user picked the model it sends again',
      picked: { model: 'anthropic/claude-opus-5-5', variant: 'high' },
      kept: false,
    },
  ])('$label', async ({ picked, kept }) => {
    const { call: updateSettings, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const { app, form } = await setUp({ updateSettings });
    form.model.value = { model: 'anthropic/claude-opus-5-5', variant: 'high' };
    form.save();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });

    form.model.value = { ...picked };
    answers[0]?.resolve({ ...SAVED, defaultModel: 'anthropic/claude-opus-5-5', defaultVariant: 'high' });
    await vi.waitFor(() => {
      expect(form.status.value).toEqual(SAVED_TEXT);
    });
    writeSettings(app.data.queryClient, { ...SAVED, defaultModel: 'anthropic/claude-opus-5-5', defaultVariant: 'max' });

    expect(form.model.value).toEqual(kept ? picked : { model: 'anthropic/claude-opus-5-5', variant: 'max' });
  });

  it('keeps what the last save did while the next one runs', async () => {
    const { call: updateSettings, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const { form } = await setUp({ updateSettings });
    form.save();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.resolve(SAVED);
    await vi.waitFor(() => {
      expect(form.status.value).toEqual(SAVED_TEXT);
    });

    form.save();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });

    expect(form.status.value).toEqual(SAVED_TEXT);
  });

  it('reloads the window in the language of the app the user saves, without saying it is saved', async () => {
    const reload = stubReload();
    const { devaim, form } = await setUp();

    form.appLanguage.value = 'fr';
    form.save();

    await vi.waitFor(() => {
      expect(reload).toHaveBeenCalledOnce();
    });
    expect({ sent: devaim.updateSettings.mock.calls[0]?.[0].appLanguage, status: form.status.value }).toEqual({ sent: 'fr', status: null });
  });

  it('saves without reloading when the language of the app stays the one of the window', async () => {
    const reload = stubReload();
    const { form } = await setUp({ language: 'fr', settings: { ...SAVED, appLanguage: 'fr' } });

    form.save();

    await vi.waitFor(() => {
      expect(form.status.value).toEqual(SAVED_TEXT);
    });
    expect(reload).not.toHaveBeenCalled();
  });

  it('follows the models the main process lists again', async () => {
    const { app, form } = await setUp();
    await vi.waitFor(() => {
      expect(form.modelList.value).toEqual(LISTED);
    });
    const relisted = generateModelList({ models: [OPUS] });

    app.data.queryClient.setQueryData(modelsQuery(app.data.agents).queryKey, relisted);

    expect(form.modelList.value).toEqual(relisted);
  });
});
