import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { CLAUDE_INSTALLER_URL, createClaudeCli } from '#main/integrations/claude-cli.ts';
import { createGoogleCloudCli } from '#main/integrations/google-cloud-cli.ts';
import { createOpenRouterSignIn } from '#main/integrations/openrouter-sign-in.ts';
import { UserFacingError } from '#shared/errors.ts';
import { FAKE_BIN_DIRECTORY } from '#test-support/fake-binaries.ts';
import { createFakeClaudeCode } from '#test-support/fake-claude-code.ts';
import { createFakeOpencodeRecord } from '#test-support/fake-opencode-calls.ts';
import { OPENROUTER_KEY, startFakeServices } from '#test-support/fake-services.ts';
import { createScriptedConfirmation, createTestModelCatalogStore, createTestSettings } from '#test-support/fakes.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createTestOpencode } from '#test-support/test-opencode.ts';
import { buildProviderSelection } from './agent-config.ts';
import {
  fetchProviderEnvironment,
  listModelProviders,
  logOutOfProvider,
  saveProviderKey,
  saveProviderKeyFromClipboard,
  setProviderEnabled,
  signInToOpenRouter,
} from './provider-accounts.ts';

delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.CLOUDSDK_CONFIG;

const CLIPBOARD_KEY = 'sk-ant-api03-demo-key-0123456789';
const NO_LOCAL_MODELS = { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] };
const GROQ_SIGN_IN = {
  id: 'groq',
  name: 'Groq',
  connections: [{ type: 'credential', id: 'cred_groq', label: 'API key', method: 'key' }],
};
const DATADOG_SIGN_IN = {
  id: 'mcp_1647c9ab3d8d3ad3',
  name: 'datadog-eu',
  connections: [{ type: 'credential', id: 'cred_datadog', label: 'datadog-eu', method: 'oauth' }],
};
const CHATGPT_SIGN_IN = {
  id: 'openai',
  name: 'OpenAI',
  connections: [{ type: 'credential', id: 'cred_chatgpt', label: 'OAuth', method: 'oauth' }],
};

const TWO_CHATGPT_SIGN_INS = {
  ...CHATGPT_SIGN_IN,
  connections: [...CHATGPT_SIGN_IN.connections, { type: 'credential', id: 'cred_chatgpt_team', label: 'Team', method: 'oauth' }],
};

async function setUpProviders({
  clipboardText = CLIPBOARD_KEY,
  confirmationAnswers = [] as boolean[],
  vertexProjectId = '',
  opencodeAccounts = [] as unknown[],
  opencodeBinaryPath = path.join(FAKE_BIN_DIRECTORY, 'opencode'),
  opencodeVariables = {} as Record<string, string>,
  claudeCode = 'missing' as 'missing' | 'signed-out' | 'signed-in',
} = {}) {
  const homedir = createTemporaryDirectory();
  const claudeExecutable =
    claudeCode === 'missing' ? null : createFakeClaudeCode(createTemporaryDirectory(), { isSignedIn: claudeCode === 'signed-in' });
  const services = await startFakeServices();
  after(() => services.close());
  const accountsPath = path.join(homedir, 'opencode-accounts.json');
  fs.writeFileSync(accountsPath, JSON.stringify(opencodeAccounts));
  const record = createFakeOpencodeRecord();
  const opencodeEnvironment = {
    DEVAIM_FAKE_OPENCODE_ACCOUNTS: accountsPath,
    DEVAIM_FAKE_OPENCODE_RECORD: record.recordPath,
    ...opencodeVariables,
  };
  return {
    homedir,
    claudeExecutable,
    readOpencodeCalls: record.readCalls,
    dependencies: {
      savedModelCatalog: createTestModelCatalogStore(),
      settings: createTestSettings(homedir, { vertexProjectId }),
      opencode: createTestOpencode({
        binaryPath: opencodeBinaryPath,
        homedir,
        environment: () => opencodeEnvironment,
      }),
      googleCloud: createGoogleCloudCli({ homedir }),
      claude: createClaudeCli({ homedir, installerUrl: CLAUDE_INSTALLER_URL, findExecutable: () => claudeExecutable }),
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

function findConnection({ providers }: { providers: Array<{ id: string; connection: string | null }> }, providerId: string) {
  return providers.find((provider) => provider.id === providerId)?.connection;
}

describe('listModelProviders', () => {
  itParam(
    'shows Vertex AI as ${value.expected} ${value.label}',
    [
      { label: 'without a project', vertexProjectId: '', isSignedIn: true, expected: null },
      { label: 'before the Google sign-in', vertexProjectId: 'acme-ai', isSignedIn: false, expected: null },
      {
        label: 'with a project and the Google sign-in',
        vertexProjectId: 'acme-ai',
        isSignedIn: true,
        expected: 'domain.providers.connection.googleCloud',
      },
    ],
    async ({ vertexProjectId, isSignedIn, expected }) => {
      const { dependencies, homedir } = await setUpProviders({ vertexProjectId });
      if (isSignedIn) {
        fs.mkdirSync(path.join(homedir, '.config', 'gcloud'), { recursive: true });
        fs.writeFileSync(path.join(homedir, '.config', 'gcloud', 'application_default_credentials.json'), '{"type":"authorized_user"}');
      }

      const providers = await listModelProviders(dependencies);

      assert.equal(findConnection(providers, 'google-vertex'), expected);
    },
  );

  it('still lists the providers and the saved keys when OpenCode cannot list its sign-ins, with a warning', async () => {
    const { dependencies } = await setUpProviders({ opencodeBinaryPath: path.join(createTemporaryDirectory(), 'missing-opencode') });
    await saveProviderKeyFromClipboard(dependencies, 'anthropic');

    const providerList = await listModelProviders(dependencies);

    assert.deepEqual(
      { connection: findConnection(providerList, 'anthropic'), warningKey: providerList.warning?.key },
      {
        connection: 'domain.providers.connection.apiKey',
        warningKey: 'settings.providers.accountsWarning',
      },
    );
  });

  it('cuts a long error of OpenCode short in the warning', async () => {
    const opencodeBinaryPath = path.join(createTemporaryDirectory(), 'opencode');
    fs.writeFileSync(opencodeBinaryPath, "#!/bin/sh\nprintf '%0500d' 0 >&2\nexit 1\n", { mode: 0o755 });
    const { dependencies } = await setUpProviders({ opencodeBinaryPath });

    const { warning } = await listModelProviders(dependencies);

    assert.equal(warning?.params.error, `${'0'.repeat(240)}…`);
  });

  it('shows ChatGPT as signed in when OpenCode holds its sign-in', async () => {
    const { dependencies } = await setUpProviders({ opencodeAccounts: [CHATGPT_SIGN_IN] });

    const providers = await listModelProviders(dependencies);

    assert.equal(findConnection(providers, 'openai'), 'domain.providers.connection.signedIn');
  });
});

describe('the account of an MCP server', () => {
  it('never shows as a model provider, next to the other providers that OpenCode holds a sign-in for', async () => {
    const { dependencies } = await setUpProviders({ opencodeAccounts: [DATADOG_SIGN_IN, GROQ_SIGN_IN] });

    const { providers } = await listModelProviders(dependencies);

    assert.deepEqual(
      providers.filter(({ company }) => company === '').map(({ id }) => id),
      ['groq'],
    );
  });

  it('cannot be signed out of or turned off as a model provider, and devaim asks nothing', async () => {
    const { dependencies, readOpencodeCalls } = await setUpProviders({ opencodeAccounts: [DATADOG_SIGN_IN] });

    await assert.rejects(() => logOutOfProvider(dependencies, DATADOG_SIGN_IN.id), /is the account of an MCP server/);
    await assert.rejects(() => setProviderEnabled(dependencies, DATADOG_SIGN_IN.id, false), /devaim does not know the provider/);

    assert.deepEqual(
      {
        questions: dependencies.confirmation.requests,
        signOuts: readOpencodeCalls().filter(([method]) => method === 'DELETE'),
        disabledProviderIds: dependencies.settings.fetch().disabledProviderIds,
      },
      { questions: [], signOuts: [], disabledProviderIds: [] },
    );
  });
});

describe('fetchProviderEnvironment', () => {
  it('passes the Vertex project with the default region', async () => {
    const { dependencies } = await setUpProviders({ vertexProjectId: 'acme-ai' });

    const environment = fetchProviderEnvironment(dependencies);

    assert.deepEqual(environment, {
      GOOGLE_VERTEX_PROJECT: 'acme-ai',
      GOOGLE_VERTEX_LOCATION: 'global',
      OPENCODE_DISABLE_FREE_MODELS: '1',
    });
  });

  it('gives OpenCode the path of the Claude Code it found', async () => {
    const { dependencies, claudeExecutable } = await setUpProviders({ claudeCode: 'signed-in' });

    const environment = fetchProviderEnvironment(dependencies);

    assert.deepEqual(environment, { OPENCODE_CLAUDE_PATH: claudeExecutable, OPENCODE_DISABLE_FREE_MODELS: '1' });
  });

  itParam(
    'lists ${value.expected} once the user ${value.action}',
    [
      {
        action: 'left the free models of OpenCode off',
        changes: {},
        expected: 'no free model',
        modelIds: ['anthropic/claude-opus-5-5', 'openai/gpt-5'],
      },
      {
        action: 'turned the free models of OpenCode on',
        changes: { areFreeModelsEnabled: true },
        expected: 'the free models',
        modelIds: ['anthropic/claude-opus-5-5', 'openai/gpt-5', 'opencode/big-pickle'],
      },
    ],
    async ({ changes, modelIds }) => {
      const { dependencies, homedir } = await setUpProviders();
      dependencies.settings.update(changes);
      const opencode = createTestOpencode({
        homedir,
        environment: () => ({ ...fetchProviderEnvironment(dependencies), DEVAIM_FAKE_OPENCODE_FREE_MODELS: '1' }),
      });

      const models = await opencode.listModels('{}');

      assert.deepEqual(
        models.map((model) => model.id),
        modelIds,
      );
    },
  );
});

describe('saveProviderKeyFromClipboard', () => {
  it('saves the key of the clipboard and gives it to the anthropic provider of OpenCode, out of the environment', async () => {
    const { dependencies } = await setUpProviders();

    const providers = await saveProviderKeyFromClipboard(dependencies, 'anthropic');

    const { providers: configProviders } = await buildProviderSelection({ settings: dependencies.settings, localModels: NO_LOCAL_MODELS });
    assert.deepEqual(
      {
        connection: findConnection(providers, 'anthropic'),
        config: configProviders.anthropic,
        environment: fetchProviderEnvironment(dependencies),
      },
      {
        connection: 'domain.providers.connection.apiKey',
        config: { settings: { apiKey: CLIPBOARD_KEY } },
        environment: { OPENCODE_DISABLE_FREE_MODELS: '1' },
      },
    );
  });

  it('refuses a clipboard that does not hold a key', async () => {
    const { dependencies } = await setUpProviders({ clipboardText: 'meeting notes from Monday' });

    const act = () => saveProviderKeyFromClipboard(dependencies, 'anthropic');

    await assert.rejects(act, (error: unknown) => error instanceof UserFacingError);
    assert.deepEqual(dependencies.settings.fetchProviderKeys(), {});
  });
});

describe('saveProviderKey', () => {
  it('saves an entered API key directly and rejects invalid keys', async () => {
    const { dependencies } = await setUpProviders();

    await assert.rejects(
      () => saveProviderKey(dependencies, 'anthropic', 'too-short'),
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.providers.invalidKey',
    );

    const providers = await saveProviderKey(dependencies, 'anthropic', CLIPBOARD_KEY);
    assert.equal(findConnection(providers, 'anthropic'), 'domain.providers.connection.apiKey');
  });
});

describe('signInToOpenRouter', () => {
  it('saves the key that OpenRouter sends back after the browser sign-in', async () => {
    const { dependencies } = await setUpProviders();

    const providers = await signInToOpenRouter(dependencies);

    assert.equal(findConnection(providers, 'openrouter'), 'domain.providers.connection.apiKey');
    assert.equal(fetchProviderEnvironment(dependencies).OPENROUTER_API_KEY, OPENROUTER_KEY);
  });
});

describe('logOutOfProvider', () => {
  itParam(
    '${value.label}',
    [
      { label: 'deletes the saved key after the user confirms', isConfirmed: true, expected: null },
      { label: 'keeps the key when the user cancels', isConfirmed: false, expected: 'domain.providers.connection.apiKey' },
    ],
    async ({ isConfirmed, expected }) => {
      const { dependencies } = await setUpProviders({ confirmationAnswers: [isConfirmed] });
      await saveProviderKeyFromClipboard(dependencies, 'anthropic');

      const providers = await logOutOfProvider(dependencies, 'anthropic');

      assert.equal(findConnection(providers, 'anthropic'), expected);
    },
  );

  it('signs out of every account of the provider in OpenCode, and of no other provider', async () => {
    const { dependencies, readOpencodeCalls } = await setUpProviders({
      confirmationAnswers: [true],
      opencodeAccounts: [TWO_CHATGPT_SIGN_INS, GROQ_SIGN_IN],
    });

    const providers = await logOutOfProvider(dependencies, 'openai');

    assert.deepEqual(
      {
        chatgpt: findConnection(providers, 'openai'),
        groq: findConnection(providers, 'groq'),
        signOuts: readOpencodeCalls().filter(([method]) => method === 'DELETE'),
      },
      {
        chatgpt: null,
        groq: 'domain.providers.connection.apiKey',
        signOuts: [
          ['DELETE', '/api/credential/cred_chatgpt'],
          ['DELETE', '/api/credential/cred_chatgpt_team'],
        ],
      },
    );
  });

  it('fails when OpenCode cannot remove the sign-in', async () => {
    const { dependencies } = await setUpProviders({
      opencodeAccounts: [GROQ_SIGN_IN],
      opencodeVariables: { DEVAIM_FAKE_OPENCODE_FAILING_ROUTE: 'DELETE /api/credential/cred_groq' },
    });

    const act = () => logOutOfProvider(dependencies, 'groq');

    await assert.rejects(act, { message: 'OpenCode answered 500 for /api/credential/cred_groq: The fake OpenCode failed on purpose.' });
  });

  it('fails and keeps the saved key when OpenCode cannot list its sign-ins', async () => {
    const { dependencies } = await setUpProviders({
      confirmationAnswers: [true],
      opencodeBinaryPath: path.join(createTemporaryDirectory(), 'missing-opencode'),
    });
    await saveProviderKeyFromClipboard(dependencies, 'anthropic');

    const act = () => logOutOfProvider(dependencies, 'anthropic');

    await assert.rejects(act, /ENOENT/);
    assert.deepEqual(Object.keys(dependencies.settings.fetchProviderKeys()), ['anthropic']);
  });
});

describe('setProviderEnabled', () => {
  it('turns a provider off and keeps its key in the provider list', async () => {
    const { dependencies } = await setUpProviders();
    await saveProviderKeyFromClipboard(dependencies, 'anthropic');

    const settings = await setProviderEnabled(dependencies, 'anthropic', false);

    assert.deepEqual(
      {
        disabledProviderIds: settings.disabledProviderIds,
        connection: findConnection(await listModelProviders(dependencies), 'anthropic'),
      },
      { disabledProviderIds: ['anthropic'], connection: 'domain.providers.connection.apiKey' },
    );
  });

  it('turns a provider back on', async () => {
    const { dependencies } = await setUpProviders();
    await setProviderEnabled(dependencies, 'claude-agent', false);
    await setProviderEnabled(dependencies, 'ollama', false);

    const settings = await setProviderEnabled(dependencies, 'claude-agent', true);

    assert.deepEqual(settings.disabledProviderIds, ['ollama']);
  });

  it('turns off a provider that OpenCode holds a sign-in for', async () => {
    const { dependencies } = await setUpProviders({ opencodeAccounts: [GROQ_SIGN_IN] });

    const settings = await setProviderEnabled(dependencies, 'groq', false);

    assert.deepEqual(settings.disabledProviderIds, ['groq']);
  });

  it('keeps the saved key of a provider turned off away from OpenCode, and keeps it saved', async () => {
    const { dependencies } = await setUpProviders();
    await saveProviderKeyFromClipboard(dependencies, 'anthropic');

    await setProviderEnabled(dependencies, 'anthropic', false);

    const { providers } = await buildProviderSelection({ settings: dependencies.settings, localModels: NO_LOCAL_MODELS });
    assert.deepEqual(
      { config: providers.anthropic, savedKeys: Object.keys(dependencies.settings.fetchProviderKeys()) },
      { config: undefined, savedKeys: ['anthropic'] },
    );
  });

  it('refuses to turn off a provider that devaim does not know', async () => {
    const { dependencies } = await setUpProviders({ opencodeAccounts: [GROQ_SIGN_IN] });

    const act = () => setProviderEnabled(dependencies, 'unknown-provider', false);

    await assert.rejects(act, /devaim does not know the provider unknown-provider/);
    assert.deepEqual(dependencies.settings.fetch().disabledProviderIds, []);
  });
});
