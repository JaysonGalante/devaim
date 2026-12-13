import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assertEditableSettings, buildEditableSettings } from './settings.ts';

describe('buildEditableSettings', () => {
  it('fills the defaults from the environment and the system language', () => {
    const environment = { homedir: '/Users/jane', locale: 'fr-FR', variables: { TRELLO_API_KEY: 'key' } };

    const settings = buildEditableSettings({}, environment);

    assert.equal(settings.repoPath, '/Users/jane/git/platform');
    assert.equal(settings.worktreeDir, '/Users/jane/git/platform-worktrees');
    assert.equal(settings.trelloApiKey, 'key');
    assert.equal(settings.appLanguage, 'fr');
  });

  it('keeps the language the user chose', () => {
    const environment = { homedir: '/h', locale: 'fr-FR', variables: {} };

    const settings = buildEditableSettings({ appLanguage: 'en' }, environment);

    assert.equal(settings.appLanguage, 'en');
  });
});

describe('assertEditableSettings', () => {
  it('refuses unknown settings', () => {
    const act = () => assertEditableSettings({ savedSecrets: {} } as never);

    assert.throws(act);
  });
});
