import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { REVERSIBLE_ENCRYPTION } from '#test-support/fakes.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { UserFacingError } from '../../../shared/errors.ts';
import { SECRET_ENVIRONMENT_VARIABLES } from '../domain/settings.ts';
import { type SecretEncryption, createSettingsStore } from './settings-store.ts';

function createStore({
  encryption = REVERSIBLE_ENCRYPTION,
  variables = {},
}: { encryption?: SecretEncryption; variables?: NodeJS.ProcessEnv } = {}) {
  const directory = createTemporaryDirectory();
  const filePath = path.join(directory, 'settings.json');
  const settings = createSettingsStore({
    filePath: () => filePath,
    environment: { homedir: directory, locale: 'en-US', variables },
    encryption,
  });
  return { settings, filePath };
}

describe('createSettingsStore', () => {
  it('saves a secret encrypted, never in plain text', () => {
    const { settings, filePath } = createStore();

    settings.update({ secrets: { figmaToken: 'figd_secret_value' } });

    assert.equal(fs.readFileSync(filePath, 'utf8').includes('figd_secret_value'), false);
    assert.equal(settings.fetchSecret('figmaToken'), 'figd_secret_value');
    assert.equal(settings.fetch().savedSecrets.figmaToken, true);
  });

  it('refuses to save a secret without a system keychain', () => {
    const { settings } = createStore({ encryption: { ...REVERSIBLE_ENCRYPTION, isAvailable: () => false } });

    const act = () => settings.update({ secrets: { figmaToken: 'figd_secret_value' } });

    assert.throws(
      act,
      (error: unknown) =>
        error instanceof UserFacingError && error.text.key === 'The system keychain is not available: secrets cannot be saved.',
    );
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

  it('keeps the saved secrets when other settings change', () => {
    const { settings } = createStore();
    settings.update({ secrets: { confluenceApiToken: 'confluence-token' } });

    settings.update({ baseBranch: 'main', secrets: {} });

    assert.equal(settings.fetch().baseBranch, 'main');
    assert.equal(settings.fetchSecret('confluenceApiToken'), 'confluence-token');
  });
});
