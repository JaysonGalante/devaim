import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { assertEditableSettings, buildEditableSettings } from './settings.ts';

describe('buildEditableSettings', () => {
  it('fills the defaults from the environment and the system language', () => {
    const environment = { homedir: '/Users/jane', locale: 'fr-FR', variables: { TRELLO_API_KEY: 'key' } };

    const settings = buildEditableSettings({}, environment);

    assert.equal(settings.repoPath, '/Users/jane/git/app');
    assert.equal(settings.worktreeDir, '/Users/jane/git/app-worktrees');
    assert.equal(settings.trelloApiKey, 'key');
    assert.equal(settings.appLanguage, 'fr');
  });

  it('keeps the language the user chose', () => {
    const environment = { homedir: '/h', locale: 'fr-FR', variables: {} };

    const settings = buildEditableSettings({ appLanguage: 'en' }, environment);

    assert.equal(settings.appLanguage, 'en');
  });
});

describe('buildEditableSettings for the theme', () => {
  const environment = { homedir: '/h', locale: 'en-US', variables: {} };

  it('follows the system by default', () => {
    const settings = buildEditableSettings({}, environment);

    assert.equal(settings.theme, 'system');
  });

  itParam('keeps the ${value} theme the user chose', ['dark', 'light'] as const, (theme) => {
    const settings = buildEditableSettings({ theme }, environment);

    assert.equal(settings.theme, theme);
  });

  it('keeps the theme of the code that the user chose, and follows the window until then', () => {
    const [byDefault, chosen] = [{}, { codeViewerThemeId: 'nord' }].map((stored) => buildEditableSettings(stored, environment));

    assert.deepEqual([byDefault?.codeViewerThemeId, chosen?.codeViewerThemeId], ['auto', 'nord']);
  });

  it('follows the system when the saved theme is unknown', () => {
    const settings = buildEditableSettings({ theme: 'sepia' } as never, environment);

    assert.equal(settings.theme, 'system');
  });
});

describe('buildEditableSettings for Vertex AI', () => {
  itParam(
    'uses ${value.label}',
    [
      { label: 'the global region and no project by default', variables: {}, expected: { vertexProjectId: '', vertexLocation: 'global' } },
      {
        label: 'the Vertex variables of the environment',
        variables: { GOOGLE_VERTEX_PROJECT: 'acme-ai', GOOGLE_VERTEX_LOCATION: 'europe-west1' },
        expected: { vertexProjectId: 'acme-ai', vertexLocation: 'europe-west1' },
      },
      {
        label: 'the Google Cloud project of the environment',
        variables: { GOOGLE_CLOUD_PROJECT: 'acme-cloud' },
        expected: { vertexProjectId: 'acme-cloud', vertexLocation: 'global' },
      },
    ],
    ({ variables, expected }) => {
      const { vertexProjectId, vertexLocation } = buildEditableSettings({}, { homedir: '/h', locale: 'en-US', variables });

      assert.deepEqual({ vertexProjectId, vertexLocation }, expected);
    },
  );
});

describe('buildEditableSettings for the model providers', () => {
  it('keeps the OpenCode free models off until the user turns them on', () => {
    const settings = buildEditableSettings({}, { homedir: '/h', locale: 'en-US', variables: {} });

    assert.equal(settings.areFreeModelsEnabled, false);
  });
});

describe('buildEditableSettings for the steps of the agents', () => {
  itParam(
    'shows them: ${value.expected}, when the user chose ${value.stored}',
    [
      { stored: undefined, expected: true },
      { stored: true, expected: true },
      { stored: false, expected: false },
    ],
    ({ stored, expected }) => {
      const settings = buildEditableSettings({ areAgentStepsShown: stored }, { homedir: '/h', locale: 'en-US', variables: {} });

      assert.equal(settings.areAgentStepsShown, expected);
    },
  );
});

describe('assertEditableSettings', () => {
  it('refuses unknown settings', () => {
    const act = () => assertEditableSettings({ savedSecrets: {} } as never);

    assert.throws(act);
  });

  it('leaves the providers turned off to their own switches', () => {
    const act = () => assertEditableSettings({ disabledProviderIds: ['anthropic'] } as never);

    assert.throws(act, /cannot change the setting disabledProviderIds/);
  });

  it('refuses a free models switch that is not true or false', () => {
    const act = () => assertEditableSettings({ areFreeModelsEnabled: 'no' } as never);

    assert.throws(act, /takes true or false/);
  });
});
