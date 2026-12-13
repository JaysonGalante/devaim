import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { FAKE_BIN_DIRECTORY } from '#test-support/fake-binaries.ts';
import { OPENROUTER_KEY, startFakeServices } from '#test-support/fake-services.ts';
import { createScriptedConfirmation, createTestSettings } from '#test-support/fakes.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { UserFacingError } from '../../../shared/errors.ts';
import { createGoogleCloudCli } from '../../integrations/google-cloud-cli.ts';
import { createOpencodeCli } from '../../integrations/opencode-cli.ts';
import { createOpenRouterSignIn } from '../../integrations/openrouter-sign-in.ts';
import {
  fetchProviderEnvironment,
  listModelProviders,
  logOutOfProvider,
  saveProviderKeyFromClipboard,
  signInToOpenRouter,
} from './provider-accounts.ts';

delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.CLOUDSDK_CONFIG;
delete process.env.XDG_DATA_HOME;

const CLIPBOARD_KEY = 'sk-ant-api03-demo-key-0123456789';

async function setUpProviders({ clipboardText = CLIPBOARD_KEY, confirmationAnswers = [] as boolean[], vertexProjectId = '' } = {}) {
  const homedir = createTemporaryDirectory();
  const services = await startFakeServices();
  after(() => services.close());
  return {
    homedir,
    dependencies: {
      settings: createTestSettings(homedir, { vertexProjectId }),
      opencode: createOpencodeCli({ binaryPath: path.join(FAKE_BIN_DIRECTORY, 'opencode'), homedir, environment: () => ({}) }),
      googleCloud: createGoogleCloudCli({ homedir }),
      clipboard: { readText: async () => clipboardText },
      openRouter: createOpenRouterSignIn({
        baseUrl: services.openRouterUrl,
        openBrowser: async (url) => {
          await fetch(url);
        },
      }),
      confirmation: createScriptedConfirmation(confirmationAnswers),
    },
  };
}

function findConnection(providers: Array<{ id: string; connection: string | null }>, providerId: string) {
  return providers.find((provider) => provider.id === providerId)?.connection;
}

describe('listModelProviders', () => {
  itParam(
    'shows Vertex AI as ${value.expected} ${value.label}',
    [
      { label: 'without a project', vertexProjectId: '', isSignedIn: true, expected: null },
      { label: 'before the Google sign-in', vertexProjectId: 'acme-ai', isSignedIn: false, expected: null },
      { label: 'with a project and the Google sign-in', vertexProjectId: 'acme-ai', isSignedIn: true, expected: 'Google Cloud' },
    ],
    async ({ vertexProjectId, isSignedIn, expected }) => {
      const { dependencies, homedir } = await setUpProviders({ vertexProjectId });
      if (isSignedIn) {
        fs.mkdirSync(path.join(homedir, '.config', 'gcloud'), { recursive: true });
        fs.writeFileSync(path.join(homedir, '.config', 'gcloud', 'application_default_credentials.json'), '{"type":"authorized_user"}');
      }

      const providers = listModelProviders(dependencies);

      assert.equal(findConnection(providers, 'google-vertex'), expected);
    },
  );
});

describe('fetchProviderEnvironment', () => {
  it('passes the Vertex project with the default region', async () => {
    const { dependencies } = await setUpProviders({ vertexProjectId: 'acme-ai' });

    const environment = fetchProviderEnvironment(dependencies);

    assert.deepEqual(environment, { GOOGLE_VERTEX_PROJECT: 'acme-ai', GOOGLE_VERTEX_LOCATION: 'global' });
  });
});

describe('saveProviderKeyFromClipboard', () => {
  it('saves the key of the clipboard and passes it to the agents', async () => {
    const { dependencies } = await setUpProviders();

    const providers = await saveProviderKeyFromClipboard(dependencies, 'anthropic');

    assert.equal(findConnection(providers, 'anthropic'), 'API key');
    assert.equal(fetchProviderEnvironment(dependencies).ANTHROPIC_API_KEY, CLIPBOARD_KEY);
  });

  it('refuses a clipboard that does not hold a key', async () => {
    const { dependencies } = await setUpProviders({ clipboardText: 'meeting notes from Monday' });

    const act = () => saveProviderKeyFromClipboard(dependencies, 'anthropic');

    await assert.rejects(act, (error: unknown) => error instanceof UserFacingError);
    assert.deepEqual(dependencies.settings.fetchProviderKeys(), {});
  });
});

describe('signInToOpenRouter', () => {
  it('saves the key that OpenRouter sends back after the browser sign-in', async () => {
    const { dependencies } = await setUpProviders();

    const providers = await signInToOpenRouter(dependencies);

    assert.equal(findConnection(providers, 'openrouter'), 'API key');
    assert.equal(fetchProviderEnvironment(dependencies).OPENROUTER_API_KEY, OPENROUTER_KEY);
  });
});

describe('logOutOfProvider', () => {
  itParam(
    '${value.label}',
    [
      { label: 'deletes the saved key after the user confirms', isConfirmed: true, expected: null },
      { label: 'keeps the key when the user cancels', isConfirmed: false, expected: 'API key' },
    ],
    async ({ isConfirmed, expected }) => {
      const { dependencies } = await setUpProviders({ confirmationAnswers: [isConfirmed] });
      await saveProviderKeyFromClipboard(dependencies, 'anthropic');

      const providers = await logOutOfProvider(dependencies, 'anthropic');

      assert.equal(findConnection(providers, 'anthropic'), expected);
    },
  );
});
