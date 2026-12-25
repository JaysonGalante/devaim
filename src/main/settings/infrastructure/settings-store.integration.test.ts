import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { REVERSIBLE_ENCRYPTION } from '#test-support/fakes.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { SECRET_ENVIRONMENT_VARIABLES } from '../domain/settings.ts';
import { type SecretEncryption, createSettingsStore } from './settings-store.ts';

function createStore({
  encryption = REVERSIBLE_ENCRYPTION,
  variables = {},
  platform = 'darwin',
}: { encryption?: SecretEncryption; variables?: NodeJS.ProcessEnv; platform?: NodeJS.Platform } = {}) {
  const directory = createTemporaryDirectory();
  const filePath = path.join(directory, 'settings.json');
  const settings = createSettingsStore({
    platform,
    filePath: () => filePath,
    environment: { homedir: directory, locale: 'en-US', variables },
    encryption,
  });
  return { settings, filePath };
}

describe('createSettingsStore', () => {
  it('keeps every model provider on until one is turned off, next to the other settings', () => {
    const { settings } = createStore();
    const before = settings.fetch().disabledProviderIds;
    settings.update({ theme: 'light' });

    settings.saveDisabledProviderIds(['anthropic']);

    assert.deepEqual(
      { before, after: settings.fetch().disabledProviderIds, theme: settings.fetch().theme },
      { before: [], after: ['anthropic'], theme: 'light' },
    );
  });

  it('forgets an MCP server that an older devaim turned off as a model provider', () => {
    const { settings } = createStore();
    settings.saveDisabledProviderIds(['anthropic', 'mcp_1647c9ab3d8d3ad3', 'mistral']);

    const { disabledProviderIds } = settings.fetch();

    assert.deepEqual(disabledProviderIds, ['anthropic', 'mistral']);
  });

  it('saves a secret encrypted, never in plain text', () => {
    const { settings, filePath } = createStore();

    settings.update({ secrets: { figmaToken: 'figd_secret_value' } });

    assert.equal(fs.readFileSync(filePath, 'utf8').includes('figd_secret_value'), false);
    assert.equal(settings.fetchSecret('figmaToken'), 'figd_secret_value');
    assert.equal(settings.fetch().savedSecrets.figmaToken, true);
  });

  itParam(
    'refuses to save a secret without a system keychain, with the advice of ${value.platform}',
    [
      { platform: 'darwin', expectedKey: 'errors.settings.keychainUnavailable' },
      { platform: 'linux', expectedKey: 'errors.settings.keychainUnavailableOnLinux' },
    ] as const,
    ({ platform, expectedKey }) => {
      const { settings } = createStore({ encryption: { ...REVERSIBLE_ENCRYPTION, isAvailable: () => false }, platform });

      const act = () => settings.update({ secrets: { figmaToken: 'figd_secret_value' } });

      assert.throws(act, (error: unknown) => error instanceof UserFacingError && error.text.key === expectedKey);
    },
  );

  it('still starts when the system keychain cannot decrypt a saved secret, and treats it as missing', () => {
    const { settings, filePath } = createStore();
    settings.update({ secrets: { figmaToken: 'figd_secret_value' } });
    const broken = createSettingsStore({
      platform: 'linux',
      filePath: () => filePath,
      environment: { homedir: path.dirname(filePath), locale: 'en-US', variables: {} },
      encryption: {
        ...REVERSIBLE_ENCRYPTION,
        decrypt: () => {
          throw new Error('The key changed.');
        },
      },
    });

    const state = { isSaved: broken.fetch().savedSecrets.figmaToken, secret: broken.fetchSecret('figmaToken') };

    assert.deepEqual(state, { isSaved: true, secret: null });
  });

  it('reads a secret from its environment variable when none is saved', () => {
    const { settings } = createStore({ variables: { [SECRET_ENVIRONMENT_VARIABLES.trelloToken]: 'token-from-environment' } });

    const secret = settings.fetchSecret('trelloToken');

    assert.equal(secret, 'token-from-environment');
  });

  it('saves a provider key encrypted, and deletes it', () => {
    const { settings, filePath } = createStore();
    settings.saveProviderKey('anthropic', 'sk-ant-api03-secret-value');

    settings.deleteProviderKey('openrouter');

    assert.equal(fs.readFileSync(filePath, 'utf8').includes('sk-ant-api03-secret-value'), false);
    assert.deepEqual(settings.fetchProviderKeys(), { anthropic: 'sk-ant-api03-secret-value' });
  });

  it('saves the theme the user chose', () => {
    const { settings } = createStore();

    settings.update({ theme: 'light' });

    assert.equal(settings.fetch().theme, 'light');
  });

  it('follows the theme of the system when the settings file is corrupt', () => {
    const { settings, filePath } = createStore();
    fs.writeFileSync(filePath, '{"theme": "li');

    const theme = settings.fetchTheme();

    assert.equal(theme, 'system');
  });

  it('keeps the saved secrets when other settings change', () => {
    const { settings } = createStore();
    settings.update({ secrets: { confluenceApiToken: 'confluence-token' } });

    settings.update({ baseBranch: 'main', secrets: {} });

    assert.equal(settings.fetch().baseBranch, 'main');
    assert.equal(settings.fetchSecret('confluenceApiToken'), 'confluence-token');
  });
});
