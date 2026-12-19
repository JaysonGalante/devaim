import { describe, expect, it, vi } from 'vitest';
import type { Settings, SettingsChanges } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { writeSettings } from './queries.ts';
import { type SettingsFormRules, useSettingsForm } from './use-settings-form.ts';

// A form of two settings: a text saved without the spaces around it, and a switch.
interface TestForm {
  readonly language: string;
  readonly isAutoModeOn: boolean;
}

const SAVED = generateSettings({ agentLanguage: 'French', defaultAutoMode: false });
const FAILURE = new UserFacingError('errors.settings.keychainUnavailable');

const RULES: SettingsFormRules<TestForm> = {
  read: (settings) => ({ language: settings.agentLanguage, isAutoModeOn: settings.defaultAutoMode }),
  toChanges: (form) => ({ agentLanguage: form.language.trim(), defaultAutoMode: form.isAutoModeOn }),
  isSent: { language: (change, sent) => change === sent, isAutoModeOn: (change, sent) => change === sent },
};

async function setUp({
  settings = SAVED,
  updateSettings = (changes: SettingsChanges) => Promise.resolve<Settings>({ ...SAVED, ...changes }),
  rules = RULES,
}: {
  settings?: Settings | null;
  updateSettings?: (changes: SettingsChanges) => Promise<Settings>;
  rules?: SettingsFormRules<TestForm>;
} = {}) {
  const { call: fetchSettings, answers: reads } = answerWhenTold<[], Settings>();
  const devaim = createFakeDevaim({ updateSettings: vi.fn(updateSettings), fetchSettings });
  const app = createScreenApp({ devaim });
  if (settings) writeSettings(app.data.queryClient, settings);
  const form = await app.mountComposable(() => {
    const { field, ...rest } = useSettingsForm(rules);
    return { language: field('language'), isAutoModeOn: field('isAutoModeOn'), ...rest };
  });
  return { app, devaim, form, reads };
}

function readFields(form: Awaited<ReturnType<typeof setUp>>['form']) {
  return { language: form.language.value, isAutoModeOn: form.isAutoModeOn.value };
}

describe('useSettingsForm', () => {
  it('gives each field as the settings hold it, once they are read', async () => {
    const { app, form, reads } = await setUp({ settings: null });
    const beforeRead = readFields(form);

    reads[0]?.resolve(SAVED);

    await vi.waitFor(() => {
      expect(form.language.value).toBe('French');
    });
    expect({ beforeRead, read: readFields(form), lastSave: form.lastSave.value, isSaving: form.isSaving.value }).toEqual({
      beforeRead: { language: undefined, isAutoModeOn: undefined },
      read: { language: 'French', isAutoModeOn: false },
      lastSave: null,
      isSaving: false,
    });
    expect(app.devaim.updateSettings).not.toHaveBeenCalled();
  });

  it('saves nothing before the settings are read', async () => {
    const { devaim, form } = await setUp({ settings: null });

    form.language.value = 'German';
    form.save();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect({
      fields: readFields(form),
      saves: devaim.updateSettings.mock.calls.length,
      isSaving: form.isSaving.value,
      lastSave: form.lastSave.value,
    }).toEqual({ fields: { language: undefined, isAutoModeOn: undefined }, saves: 0, isSaving: false, lastSave: null });
  });

  it('follows each setting that another screen or the main process changes, until the user changes it', async () => {
    const { app, form } = await setUp();

    form.language.value = 'German';
    writeSettings(app.data.queryClient, { ...SAVED, agentLanguage: 'Spanish', defaultAutoMode: true });

    expect(readFields(form)).toEqual({ language: 'German', isAutoModeOn: true });
  });

  it('keeps the value of a field that is given no value', async () => {
    const { form } = await setUp();

    form.language.value = undefined;

    expect(form.language.value).toBe('French');
  });

  it('saves the values the form shows, as its rules turn them into changes of the settings, and says it saved them', async () => {
    const { devaim, form } = await setUp();
    form.language.value = '  German ';

    form.save();

    await vi.waitFor(() => {
      expect(form.lastSave.value).toEqual({ isSaved: true });
    });
    expect(devaim.updateSettings.mock.calls).toEqual([[{ agentLanguage: 'German', defaultAutoMode: false }]]);
  });

  it('has the fields it saved follow the settings again, by value, and keeps a change the user made while the save ran', async () => {
    const { call: updateSettings, answers } = answerWhenTold<[SettingsChanges], Settings>();
    const { app, form } = await setUp({ updateSettings });
    form.language.value = '  German ';
    form.isAutoModeOn.value = true;
    form.save();
    const whileSaving = form.isSaving.value;
    form.isAutoModeOn.value = false;
    form.isAutoModeOn.value = true;
    form.language.value = 'Italian';
    await vi.waitUntil(() => answers.length === 1);

    answers[0]?.resolve({ ...SAVED, agentLanguage: 'German', defaultAutoMode: true });
    await vi.waitFor(() => {
      expect(form.isSaving.value).toBe(false);
    });
    writeSettings(app.data.queryClient, { ...SAVED, agentLanguage: 'Spanish', defaultAutoMode: false });

    expect({ whileSaving, fields: readFields(form) }).toEqual({ whileSaving: true, fields: { language: 'Italian', isAutoModeOn: false } });
  });

  it('compares each change with what the save sent by the rule of its field', async () => {
    const { app, form } = await setUp({
      rules: { ...RULES, isSent: { ...RULES.isSent, language: (change, sent) => change.trim() === sent.trim() } },
    });
    form.language.value = 'German';
    form.save();
    form.language.value = ' German  ';

    await vi.waitFor(() => {
      expect(form.lastSave.value).toEqual({ isSaved: true });
    });
    writeSettings(app.data.queryClient, { ...SAVED, agentLanguage: 'Spanish' });

    expect(form.language.value).toBe('Spanish');
  });

  it('says why the save failed and keeps what the user changed, until the next save ends', async () => {
    const updateSettings = vi
      .fn<(changes: SettingsChanges) => Promise<Settings>>()
      .mockRejectedValueOnce(FAILURE)
      .mockImplementationOnce(() => new Promise(() => undefined));
    const { app, form } = await setUp({ updateSettings });
    form.language.value = 'German';
    form.save();
    await vi.waitFor(() => {
      expect(form.lastSave.value).toEqual({ isSaved: false, error: FAILURE });
    });
    writeSettings(app.data.queryClient, { ...SAVED, agentLanguage: 'Spanish' });

    form.save();

    await vi.waitFor(() => {
      expect(updateSettings).toHaveBeenCalledTimes(2);
    });
    expect({ fields: readFields(form), lastSave: form.lastSave.value, isSaving: form.isSaving.value }).toEqual({
      fields: { language: 'German', isAutoModeOn: false },
      lastSave: { isSaved: false, error: FAILURE },
      isSaving: true,
    });
  });

  it('forgets nothing and tells nothing when a save reloads the window', async () => {
    const onSaved = vi.fn(() => true);
    const { app, form } = await setUp({ rules: { ...RULES, onSaved } });
    form.language.value = 'German';

    form.save();

    await vi.waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith({ language: 'German', isAutoModeOn: false });
    });
    writeSettings(app.data.queryClient, { ...SAVED, agentLanguage: 'Spanish' });
    expect({ language: form.language.value, lastSave: form.lastSave.value }).toEqual({ language: 'German', lastSave: null });
  });

  it('forgets what it saved when the save does not reload the window', async () => {
    const onSaved = vi.fn(() => false);
    const { app, form } = await setUp({ rules: { ...RULES, onSaved } });
    form.language.value = 'German';

    form.save();

    await vi.waitFor(() => {
      expect(form.lastSave.value).toEqual({ isSaved: true });
    });
    writeSettings(app.data.queryClient, { ...SAVED, agentLanguage: 'Spanish' });
    expect(form.language.value).toBe('Spanish');
  });
});
