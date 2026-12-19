import { useQuery } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import type { AccountsSummary, Settings, SettingsChanges } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateAccounts, generateSettings } from '#test-support/generators/settings.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { ACCOUNT_FORMS, type AccountFormId } from '../domain/accounts.ts';
import { accountsQuery, writeSettings } from './queries.ts';
import { useAccountForm } from './use-account-form.ts';

const SAVED = generateSettings({
  trelloApiKey: 'key',
  confluenceSiteUrl: 'https://acme.atlassian.net',
  confluenceEmail: 'me@acme.dev',
  savedSecrets: { trelloToken: false, confluenceApiToken: true, figmaToken: false },
});
const FAILURE = new UserFacingError('errors.settings.keychainUnavailableOnLinux');

// The settings the main process answers a save with: the changes, and the tokens it saved, which it never gives back.
function answerSave(changes: SettingsChanges, settings: Settings = SAVED): Promise<Settings> {
  const { secrets = {}, ...fields } = changes;
  const savedSecrets = { ...settings.savedSecrets };
  for (const [name, value] of Object.entries(secrets)) if (value) savedSecrets[name as keyof typeof savedSecrets] = true;
  return Promise.resolve({ ...settings, ...fields, savedSecrets });
}

async function setUp(
  form: AccountFormId,
  updateSettings: (changes: SettingsChanges) => Promise<Settings> = (changes) => answerSave(changes),
) {
  const devaim = createFakeDevaim({ updateSettings: vi.fn(updateSettings), fetchAccounts: () => Promise.resolve(generateAccounts()) });
  const app = createScreenApp({ devaim });
  writeSettings(app.data.queryClient, SAVED);
  const accountForm = await app.mountComposable(() => useAccountForm(ACCOUNT_FORMS[form]));
  return { app, devaim, form: accountForm };
}

function readForm(form: Awaited<ReturnType<typeof setUp>>['form']) {
  return { values: form.values.value, savedTokens: [...form.savedTokens.value], status: form.status.value };
}

describe('useAccountForm', () => {
  it('shows the settings of the form, empty token fields, and which tokens the settings hold', async () => {
    const { form } = await setUp('confluence');

    expect(readForm(form)).toEqual({
      values: { confluenceSiteUrl: 'https://acme.atlassian.net', confluenceEmail: 'me@acme.dev', confluenceApiToken: '' },
      savedTokens: ['confluenceApiToken'],
      status: null,
    });
  });

  it('keeps what the user types in a field, and leaves the other fields to the settings', async () => {
    const { app, form } = await setUp('trello');

    form.values.value = { trelloApiKey: 'new key', trelloToken: 'token' };
    writeSettings(app.data.queryClient, { ...SAVED, trelloApiKey: 'other key' });
    const afterTyping = form.values.value;
    form.values.value = { ...form.values.value, trelloToken: 'token 2' };

    expect({ afterTyping, afterMore: form.values.value }).toEqual({
      afterTyping: { trelloApiKey: 'new key', trelloToken: 'token' },
      afterMore: { trelloApiKey: 'new key', trelloToken: 'token 2' },
    });
  });

  it('leaves a field the user did not type in to the settings, when the form gives back every value with the one typed', async () => {
    const { app, form } = await setUp('trello');

    form.values.value = { ...form.values.value, trelloToken: 'token' };
    writeSettings(app.data.queryClient, { ...SAVED, trelloApiKey: 'other key' });

    expect(form.values.value).toEqual({ trelloApiKey: 'other key', trelloToken: 'token' });
  });

  it('saves the settings without the spaces around them and the tokens typed, then empties the tokens and shows what it saved', async () => {
    const { devaim, form } = await setUp('confluence');
    form.values.value = {
      confluenceSiteUrl: '  https://other.atlassian.net ',
      confluenceEmail: 'me@acme.dev',
      confluenceApiToken: ' secret ',
    };

    form.save();

    await vi.waitFor(() => {
      expect(form.status.value).toEqual(text('settings.form.saved'));
    });
    expect({ sent: devaim.updateSettings.mock.calls, form: readForm(form) }).toEqual({
      sent: [
        [{ confluenceSiteUrl: 'https://other.atlassian.net', confluenceEmail: 'me@acme.dev', secrets: { confluenceApiToken: 'secret' } }],
      ],
      form: {
        values: { confluenceSiteUrl: 'https://other.atlassian.net', confluenceEmail: 'me@acme.dev', confluenceApiToken: '' },
        savedTokens: ['confluenceApiToken'],
        status: text('settings.form.saved'),
      },
    });
  });

  it('sends no token the user left empty, and says a token is saved only once the settings hold it', async () => {
    const { devaim, form } = await setUp('trello');
    form.values.value = { trelloApiKey: 'new key', trelloToken: '   ' };

    form.save();

    await vi.waitFor(() => {
      expect(form.status.value).toEqual(text('settings.form.saved'));
    });
    expect({ sent: devaim.updateSettings.mock.calls, savedTokens: [...form.savedTokens.value] }).toEqual({
      sent: [[{ trelloApiKey: 'new key' }]],
      savedTokens: [],
    });
  });

  it('says it saves while the save runs, which takes until a screen showing the accounts read them again', async () => {
    const { call: fetchAccounts, answers } = answerWhenTold<[], AccountsSummary>();
    const devaim = createFakeDevaim({ updateSettings: vi.fn((changes: SettingsChanges) => answerSave(changes)), fetchAccounts });
    const app = createScreenApp({ devaim });
    writeSettings(app.data.queryClient, SAVED);
    const { form } = await app.mountComposable(() => ({
      form: useAccountForm(ACCOUNT_FORMS.figma),
      cards: useQuery(accountsQuery(app.data.settings)),
    }));
    answers[0]?.resolve(generateAccounts());
    form.values.value = { figmaToken: 'figd_token' };

    form.save();
    await vi.waitUntil(() => answers.length === 2);
    const whileReading = form.status.value;
    answers[1]?.resolve(generateAccounts({ figma: { isConnected: true, name: 'demo' } }));

    await vi.waitFor(() => {
      expect(form.status.value).toEqual(text('settings.form.saved'));
    });
    expect(whileReading).toEqual(text('settings.form.saving'));
  });

  it('says why the save failed and keeps what the user typed, until the next save starts', async () => {
    const updateSettings = vi
      .fn<(changes: SettingsChanges) => Promise<Settings>>()
      .mockRejectedValueOnce(FAILURE)
      .mockImplementationOnce(() => new Promise(() => undefined));
    const { form } = await setUp('figma', updateSettings);
    form.values.value = { figmaToken: 'figd_token' };
    form.save();
    await vi.waitFor(() => {
      expect(form.status.value).toEqual(text('errors.settings.keychainUnavailableOnLinux'));
    });
    const afterFailure = readForm(form);

    form.save();

    await vi.waitFor(() => {
      expect(form.status.value).toEqual(text('settings.form.saving'));
    });
    expect({ afterFailure, afterRetry: form.status.value }).toEqual({
      afterFailure: {
        values: { figmaToken: 'figd_token' },
        savedTokens: [],
        status: text('errors.settings.keychainUnavailableOnLinux'),
      },
      afterRetry: text('settings.form.saving'),
    });
  });
});
