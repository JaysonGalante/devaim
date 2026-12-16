import assert from 'node:assert/strict';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createOpencodeCli } from '#main/integrations/opencode-cli.ts';
import { UserFacingError } from '#shared/errors.ts';
import { FAKE_BIN_DIRECTORY } from '#test-support/fake-binaries.ts';
import { createTestSettings } from '#test-support/fakes.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import {
  cancelProviderOAuthSignIn,
  completeProviderOAuthSignIn,
  connectProviderWithApiKey,
  createProviderSignInSessions,
  fetchProviderSignInMethods,
  pollProviderOAuthSignIn,
  startProviderOAuthSignIn,
} from './provider-sign-in.ts';

function setUpProviderSignIn(extraEnv: Record<string, string> = {}) {
  const root = createTemporaryDirectory();
  const accountsPath = path.join(root, 'accounts.json');
  const openedUrls: string[] = [];
  const providerSignInSessions = createProviderSignInSessions();
  after(() => providerSignInSessions.closeAll());
  const dependencies = {
    settings: createTestSettings(root),
    googleCloud: { isInstalled: () => false, hasApplicationDefaultCredentials: () => false },
    opencode: createOpencodeCli({
      binaryPath: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
      homedir: root,
      environment: () => ({ DEVAIM_FAKE_OPENCODE_ACCOUNTS: accountsPath, ...extraEnv }),
    }),
    providerSignInSessions,
    openBrowser: async (url: string) => {
      openedUrls.push(url);
    },
  };
  return { dependencies, openedUrls };
}

describe('provider sign-in', () => {
  it('connects an OpenCode provider with an API key and marks it connected', async () => {
    const { dependencies } = setUpProviderSignIn();

    const methods = await fetchProviderSignInMethods(dependencies, 'openai');
    assert.deepEqual(
      methods.map((method) => method.type),
      ['oauth', 'key'],
    );

    const list = await connectProviderWithApiKey(dependencies, { providerId: 'openai', key: 'sk-openai-demo-12345' });

    assert.equal(list.providers.find((provider) => provider.id === 'openai')?.connection, 'domain.providers.connection.apiKey');
  });

  it('starts OAuth for a specific provider, opens the browser, polls to completion, and cleans up the session', async () => {
    const { dependencies, openedUrls } = setUpProviderSignIn({ DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: '50' });

    const attempt = await startProviderOAuthSignIn(dependencies, {
      providerId: 'github-copilot',
      methodId: 'device',
      answers: { deploymentType: 'github.com' },
    });

    assert.equal(openedUrls[0], 'https://github.com/login/device');
    assert.match(attempt.instructions, /DEMO-1234/);
    let status = await pollProviderOAuthSignIn(dependencies, attempt.attemptId);
    for (let tries = 0; tries < 20 && status.status === 'pending'; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      status = await pollProviderOAuthSignIn(dependencies, attempt.attemptId);
    }
    assert.equal(status.status, 'complete');
    assert.equal(dependencies.providerSignInSessions.get(attempt.attemptId), undefined);
  });

  it('validates required form fields before starting OAuth', async () => {
    const { dependencies } = setUpProviderSignIn();

    await assert.rejects(
      () =>
        startProviderOAuthSignIn(dependencies, {
          providerId: 'github-copilot',
          methodId: 'device',
          answers: { deploymentType: 'enterprise', enterpriseUrl: '' },
        }),
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.providers.missingField',
    );
  });

  it('completes OAuth manually with a pasted code and supports cancellation', async () => {
    const { dependencies } = setUpProviderSignIn({ DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: 'never' });

    const cancelled = await startProviderOAuthSignIn(dependencies, { providerId: 'openai', methodId: 'chatgpt-token-sharing' });
    await cancelProviderOAuthSignIn(dependencies, cancelled.attemptId);
    assert.equal(dependencies.providerSignInSessions.get(cancelled.attemptId), undefined);

    const manual = await startProviderOAuthSignIn(dependencies, { providerId: 'openai', methodId: 'chatgpt-token-sharing' });
    const list = await completeProviderOAuthSignIn(dependencies, { attemptId: manual.attemptId, code: 'auth-code-123' });
    assert.equal(list.providers.find((provider) => provider.id === 'openai')?.connection, 'domain.providers.connection.signedIn');
  });

  it('rejects new OAuth sessions once sessions are closed on quit', async () => {
    const { dependencies } = setUpProviderSignIn({ DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: 'never' });
    await dependencies.providerSignInSessions.closeAll();

    await assert.rejects(
      () => startProviderOAuthSignIn(dependencies, { providerId: 'openai', methodId: 'chatgpt-token-sharing' }),
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.providers.noSignInAttempt',
    );
  });
});
