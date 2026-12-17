import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { type DevaimSession, launchDevaim, listOpenedUrls } from './support/launch-devaim.ts';

function createOpencodeAccounts(): string {
  const filePath = path.join(createTemporaryDirectory(), 'accounts.json');
  fs.writeFileSync(filePath, '[]');
  return filePath;
}

async function openModelProviders(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
  await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Model providers' }).click();
}

function findProviderCard(devaim: DevaimSession, name: string) {
  return devaim.page.getByRole('article').filter({ has: devaim.page.getByRole('heading', { name, exact: true }) });
}

describe('model providers', () => {
  it('connects Vertex AI with the Google sign-in, without any key', async () => {
    const devaim = await launchDevaim({ settings: { vertexProjectId: 'acme-ai-platform' } });
    after(() => devaim.close());
    await openModelProviders(devaim);

    await devaim.page.getByRole('button', { name: 'Sign in with Google' }).click();

    await devaim.page.getByText('Connected', { exact: true }).waitFor();
  });

  it('opens the terminal of the Google sign-in under the Vertex AI card, above the Claude subscription', async () => {
    const devaim = await launchDevaim({ settings: { vertexProjectId: 'acme-ai-platform' } });
    after(() => devaim.close());
    await openModelProviders(devaim);

    await devaim.page.getByRole('button', { name: 'Sign in with Google' }).click();

    const terminal = devaim.page.getByRole('region', { name: 'Terminal', exact: true }).filter({ hasText: 'Your browser has been opened' });
    await terminal.waitFor();
    const claudeCard = devaim.page.getByRole('article').filter({ has: devaim.page.getByRole('heading', { name: 'Claude subscription' }) });
    const [terminalBox, claudeCardBox] = await Promise.all([terminal.boundingBox(), claudeCard.boundingBox()]);
    assert.equal((terminalBox?.y ?? Infinity) < (claudeCardBox?.y ?? 0), true);
  });

  it('keeps the provider cards and says why when OpenCode cannot list its sign-ins', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_OPENCODE_BIN: '/nonexistent/opencode' } });
    after(() => devaim.close());
    await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();

    await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Model providers' }).click();

    await devaim.page
      .getByRole('status')
      .getByText(/^OpenCode did not list its sign-ins/)
      .waitFor();
    await findProviderCard(devaim, 'Claude API').getByRole('button', { name: 'Paste key from clipboard' }).waitFor();
  });

  it('prompts ChatGPT OAuth directly in a dialog instead of a generic bottom terminal', async () => {
    const devaim = await launchDevaim({
      environment: { DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts(), DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: '150' },
    });
    after(() => devaim.close());
    await openModelProviders(devaim);

    const chatGptCard = findProviderCard(devaim, 'ChatGPT');
    await chatGptCard.getByRole('button', { name: 'Sign in', exact: true }).click();

    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to ChatGPT' });
    await dialog.getByRole('button', { name: 'Sign in with ChatGPT' }).click();
    await dialog.waitFor({ state: 'detached' });

    await chatGptCard.getByText('Signed in', { exact: true }).waitFor();
    assert.equal(await devaim.page.getByRole('region', { name: 'Terminal', exact: true }).count(), 0);
    assert.deepEqual(await listOpenedUrls(devaim.app), ['https://auth.example.test/openai/chatgpt-token-sharing']);
  });

  it('lets the user enter a ChatGPT API key directly from the Sign in dialog', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts() } });
    after(() => devaim.close());
    await openModelProviders(devaim);

    const chatGptCard = findProviderCard(devaim, 'ChatGPT');
    await chatGptCard.getByRole('button', { name: 'Sign in', exact: true }).click();

    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to ChatGPT' });
    await dialog.getByRole('button', { name: 'API key' }).click();
    await dialog.getByLabel('API key').fill('sk-openai-direct-key-123456');
    await dialog.getByRole('button', { name: 'Save key' }).click();
    await dialog.waitFor({ state: 'detached' });

    await chatGptCard.getByText('API key', { exact: true }).waitFor();
  });

  it('prompts GitHub Copilot deployment options, shows the device code, and connects via OAuth', async () => {
    const devaim = await launchDevaim({
      environment: { DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts(), DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: '300' },
    });
    after(() => devaim.close());
    await openModelProviders(devaim);

    const copilotCard = findProviderCard(devaim, 'GitHub Copilot');
    await copilotCard.getByRole('button', { name: 'Sign in', exact: true }).click();

    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to GitHub Copilot' });
    const deploymentSelect = dialog.getByLabel('Select GitHub deployment type');
    await deploymentSelect.selectOption('enterprise');
    await dialog.getByLabel('Enter your GitHub Enterprise URL or domain').waitFor();
    await deploymentSelect.selectOption('github.com');
    await dialog.getByRole('button', { name: 'Continue' }).click();

    await dialog.getByText('DEMO-1234', { exact: true }).waitFor();
    await dialog.waitFor({ state: 'detached' });

    await copilotCard.getByText('Signed in', { exact: true }).waitFor();
    assert.deepEqual(await listOpenedUrls(devaim.app), ['https://github.com/login/device']);
  });

  it('lets the user enter an API key directly on API-key provider cards', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openModelProviders(devaim);

    const claudeApiCard = findProviderCard(devaim, 'Claude API');
    await claudeApiCard.getByRole('button', { name: 'Enter key', exact: true }).click();

    const dialog = devaim.page.getByRole('dialog', { name: 'API key for Claude API' });
    await dialog.getByLabel('API key').fill('short');
    await dialog.getByRole('button', { name: 'Save key' }).click();
    await dialog.getByRole('alert').getByText('Enter a valid API key.').waitFor();

    await dialog.getByLabel('API key').fill('sk-ant-api03-direct-key-123456');
    await dialog.getByRole('button', { name: 'Save key' }).click();
    const hasKeychain = await devaim.app.evaluate(({ safeStorage }) => safeStorage.isEncryptionAvailable());
    if (hasKeychain) {
      await dialog.waitFor({ state: 'detached' });
      await claudeApiCard.getByText('API key', { exact: true }).waitFor();
    } else {
      await dialog
        .getByRole('alert')
        .getByText(/keychain is not available/i)
        .waitFor();
    }
  });
});
