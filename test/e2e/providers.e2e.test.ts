import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Settings } from '#shared/contract';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { readAccessibleDescription } from './support/accessibility-tree.ts';
import {
  type DevaimSession,
  answerNextConfirmation,
  launchDevaim,
  listOpenedUrls,
  listShownConfirmations,
} from './support/launch-devaim.ts';
import { answerMainProcessCalls, countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { showSettingsSection } from './support/settings-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

// ChatGPT, signed in to OpenCode in the browser.
const SIGNED_IN_CHATGPT = {
  id: 'openai',
  name: 'OpenAI',
  connections: [{ type: 'credential', id: 'cred_openai', label: 'ChatGPT', method: 'oauth' }],
};

function createOpencodeAccounts(accounts: unknown[] = []): string {
  const filePath = path.join(createTemporaryDirectory(), 'accounts.json');
  fs.writeFileSync(filePath, JSON.stringify(accounts));
  return filePath;
}

function readSettings(devaim: DevaimSession): Partial<Settings> {
  return JSON.parse(fs.readFileSync(path.join(devaim.rootPath, 'user-data', 'settings.json'), 'utf8')) as Partial<Settings>;
}

async function openModelProviders(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
  await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Model providers' }).click();
}

function findProviderCard(devaim: DevaimSession, name: string) {
  return devaim.page.getByRole('article', { name, exact: true });
}

describe('model providers', () => {
  it('connects Vertex AI with the Google sign-in, without any key', async () => {
    const devaim = await launchDevaim({ settings: { vertexProjectId: 'acme-ai-platform' } });
    after(() => devaim.close());
    await openModelProviders(devaim);

    await devaim.page.getByRole('button', { name: 'Sign in with Google' }).click();

    // Accounts, shown before and hidden now, has cards that are connected too.
    await devaim.page.getByText('Connected', { exact: true }).filter({ visible: true }).waitFor();
  });

  it('opens the terminal of the Google sign-in under the Vertex AI card, above Claude Code (via OpenCode)', async () => {
    const devaim = await launchDevaim({ settings: { vertexProjectId: 'acme-ai-platform' } });
    after(() => devaim.close());
    await openModelProviders(devaim);

    await devaim.page.getByRole('button', { name: 'Sign in with Google' }).click();

    const terminal = devaim.page.getByRole('region', { name: 'Terminal', exact: true }).filter({ hasText: 'Your browser has been opened' });
    await terminal.waitFor();
    const claudeCard = devaim.page
      .getByRole('article')
      .filter({ has: devaim.page.getByRole('heading', { name: 'Claude Code (via OpenCode)' }) });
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
    await chatGptCard.getByRole('button', { name: 'Sign in to ChatGPT', exact: true }).click();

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
    await chatGptCard.getByRole('button', { name: 'Sign in to ChatGPT', exact: true }).click();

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
    await copilotCard.getByRole('button', { name: 'Sign in to GitHub Copilot', exact: true }).click();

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
    await claudeApiCard.getByRole('button', { name: 'Enter key for Claude API', exact: true }).click();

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
  it('saves the switch of the OpenCode free models, which shows the same when the section shows again', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openModelProviders(devaim);
    const freeModels = devaim.page.getByRole('switch', { name: 'OpenCode free models' });

    await freeModels.click();

    await waitUntil(() => readSettings(devaim).areFreeModelsEnabled === true);
    await showSettingsSection(devaim, 'Accounts');
    await showSettingsSection(devaim, 'Model providers');
    assert.deepEqual(
      { isOn: await freeModels.isChecked(), isSaved: readSettings(devaim).areFreeModelsEnabled },
      { isOn: true, isSaved: true },
    );
  });

  it('turns the switch of the free models back and says why when the settings cannot be saved, with the focus on it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const userDataPath = path.join(devaim.rootPath, 'user-data');
    await openModelProviders(devaim);
    const freeModels = devaim.page.getByRole('switch', { name: 'OpenCode free models' });
    await freeModels.waitFor();

    fs.chmodSync(userDataPath, 0o555);
    try {
      await freeModels.click();
      await devaim.page
        .getByRole('alert')
        .getByText(/^EACCES: permission denied, open '.*settings\.json/)
        .waitFor();
    } finally {
      fs.chmodSync(userDataPath, 0o755);
    }

    assert.deepEqual(
      {
        isOn: await freeModels.isChecked(),
        isFocused: await waitForFocus(freeModels),
        isSaved: readSettings(devaim).areFreeModelsEnabled ?? false,
      },
      { isOn: false, isFocused: true, isSaved: false },
    );
  });

  it('saves the Google Cloud project and the region of Vertex AI, which marks the step of the project done', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openModelProviders(devaim);
    const projectStep = devaim.page.getByRole('listitem').filter({ hasText: 'Choose the Google Cloud project' });
    await projectStep.waitFor();
    const wasDone = await projectStep.getByText('(done)').count();
    await devaim.page.getByLabel('Project ID', { exact: true }).fill('acme-ai-platform');
    await devaim.page.getByLabel('Region', { exact: true }).fill('europe-west4');

    await devaim.page.getByRole('button', { name: 'Save the Vertex AI project', exact: true }).click();

    await projectStep.getByText('(done)').waitFor();
    const { vertexProjectId, vertexLocation } = readSettings(devaim);
    assert.deepEqual(
      { wasDone, saved: { vertexProjectId, vertexLocation } },
      { wasDone: 0, saved: { vertexProjectId: 'acme-ai-platform', vertexLocation: 'europe-west4' } },
    );
  });

  it('turns Vertex AI off: its card says Off, its steps can no longer be used, and its switch keeps the focus', async () => {
    const devaim = await launchDevaim({ settings: { vertexProjectId: 'acme-ai-platform' } });
    after(() => devaim.close());
    await openModelProviders(devaim);
    const toggle = devaim.page.getByRole('switch', { name: 'Use Vertex AI' });
    const signIn = devaim.page.getByRole('button', { name: 'Sign in with Google' });
    await signIn.waitFor();
    const wasEnabled = await signIn.isEnabled();

    await toggle.click();

    await devaim.page.getByText('Off', { exact: true }).waitFor();
    assert.deepEqual(
      {
        wasEnabled,
        isOn: await toggle.isChecked(),
        isFocused: await waitForFocus(toggle),
        enabled: {
          signIn: await signIn.isEnabled(),
          projectId: await devaim.page.getByLabel('Project ID', { exact: true }).isEnabled(),
          region: await devaim.page.getByLabel('Region', { exact: true }).isEnabled(),
          save: await devaim.page.getByRole('button', { name: 'Save the Vertex AI project', exact: true }).isEnabled(),
        },
        saved: readSettings(devaim).disabledProviderIds,
      },
      {
        wasEnabled: true,
        isOn: false,
        isFocused: true,
        enabled: { signIn: false, projectId: false, region: false, save: false },
        saved: ['google-vertex'],
      },
    );
  });

  it('turns the switch of a provider back when the settings cannot be saved, says why, and gives it the focus back', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const userDataPath = path.join(devaim.rootPath, 'user-data');
    await openModelProviders(devaim);
    const card = findProviderCard(devaim, 'Claude API');
    const toggle = card.getByRole('switch', { name: 'Use Claude API' });
    await toggle.waitFor();

    fs.chmodSync(userDataPath, 0o555);
    const releaseSave = await holdMainProcessCalls(devaim.app, 'setProviderEnabled');
    try {
      await toggle.click();
      // The switch waits while it saves, which takes the focus from it. Chromium moves the focus once it draws a frame,
      // which the hidden window of the tests may not do during a quick save.
      await devaim.page.waitForFunction(() => document.activeElement === document.body, undefined, { polling: 100 });
      await releaseSave();
      await devaim.page
        .getByRole('alert')
        .getByText(/^EACCES: permission denied, open '.*settings\.json/)
        .waitFor();
    } finally {
      fs.chmodSync(userDataPath, 0o755);
    }

    assert.deepEqual(
      {
        isOn: await toggle.isChecked(),
        isEnabled: await toggle.isEnabled(),
        isFocused: await waitForFocus(toggle),
        offPills: await card.getByText('Off', { exact: true }).count(),
      },
      { isOn: true, isEnabled: true, isFocused: true, offPills: 0 },
    );
  });

  it('says in the card of a provider, in view, why the clipboard holds no key to paste, until the next change of that provider', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    // The clipboard of the main process, not the one of the computer, which the test leaves alone.
    await devaim.app.evaluate(({ clipboard }) => {
      clipboard.readText = () => Promise.resolve('not a key');
    });
    await openModelProviders(devaim);
    const card = findProviderCard(devaim, 'DeepSeek');
    const reason = card.getByRole('alert').getByText('The clipboard does not hold an API key. Copy the key, then try again.');
    // The button is on the last line of the window: the reason, under it, is out of view.
    const paste = card.getByRole('button', { name: 'Paste key from clipboard for DeepSeek', exact: true });
    await paste.evaluate((button) => {
      button.scrollIntoView({ block: 'end' });
    });

    await paste.click();

    await reason.waitFor();
    const isInView = await reason.evaluate((alert) => alert.getBoundingClientRect().bottom <= window.innerHeight);
    await devaim.page.getByRole('switch', { name: 'Use Mistral' }).click();
    await findProviderCard(devaim, 'Mistral').getByText('Off', { exact: true }).waitFor();
    const isKept = await reason.isVisible();
    await devaim.page.getByRole('switch', { name: 'Use DeepSeek' }).click();
    await reason.waitFor({ state: 'detached' });
    assert.deepEqual({ isInView, isKept }, { isInView: true, isKept: true });
  });

  it('ignores a second press of Paste key from clipboard while the first one runs, with the focus kept', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await devaim.app.evaluate(({ clipboard }) => {
      clipboard.readText = () => Promise.resolve('not a key');
    });
    await openModelProviders(devaim);
    const card = findProviderCard(devaim, 'Claude API');
    const paste = card.getByRole('button', { name: 'Paste key from clipboard for Claude API', exact: true });
    const release = await holdMainProcessCalls(devaim.app, 'saveProviderKeyFromClipboard');
    const calls = await countMainProcessCalls(devaim.app, 'saveProviderKeyFromClipboard');

    await paste.dblclick();

    const whileRunning = { isFocused: await waitForFocus(paste), unavailable: await paste.getAttribute('aria-disabled') };
    await release();
    await card.getByRole('alert').getByText('The clipboard does not hold an API key. Copy the key, then try again.').waitFor();
    assert.deepEqual(
      { whileRunning, calls: await calls(), unavailable: await paste.getAttribute('aria-disabled') },
      { whileRunning: { isFocused: true, unavailable: 'true' }, calls: 1, unavailable: null },
    );
  });

  it('keeps the card of Vertex AI when a later read fails, and says why above it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openModelProviders(devaim);
    const card = devaim.page.getByRole('article', { name: 'Vertex AI', exact: true });
    await card.waitFor();
    await answerMainProcessCalls(devaim.app, 'fetchVertexStatus', [{ error: 'gcloud did not answer.' }]);

    await showSettingsSection(devaim, 'Accounts');
    await showSettingsSection(devaim, 'Model providers');

    const reason = devaim.page.getByRole('alert').getByText('gcloud did not answer.', { exact: true });
    await reason.waitFor();
    const [reasonBox, cardBox] = await Promise.all([reason.boundingBox(), card.boundingBox()]);
    assert.equal((reasonBox?.y ?? Infinity) < (cardBox?.y ?? 0), true);
  });

  it('opens the page that gives a key of a provider in the browser', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openModelProviders(devaim);

    await findProviderCard(devaim, 'Claude API').getByRole('button', { name: 'Get a key' }).click();

    await waitUntil(async () => (await listOpenedUrls(devaim.app)).length > 0);
    assert.deepEqual(await listOpenedUrls(devaim.app), ['https://console.anthropic.com/settings/keys']);
  });

  it('disconnects a provider after a confirmation, says so, offers to sign in again, and gives the focus to its title', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts([SIGNED_IN_CHATGPT]) } });
    after(() => devaim.close());
    await openModelProviders(devaim);
    const card = findProviderCard(devaim, 'ChatGPT');
    await card.getByText('Signed in', { exact: true }).waitFor();
    await answerNextConfirmation(devaim.app, true);

    await card.getByRole('button', { name: 'Disconnect ChatGPT', exact: true }).click();

    await card.getByText('Not connected', { exact: true }).waitFor();
    await devaim.page.getByRole('status').getByText('ChatGPT is disconnected.', { exact: true }).waitFor({ state: 'attached' });
    assert.deepEqual(
      {
        isTitleFocused: await waitForFocus(card.getByRole('heading', { name: 'ChatGPT', exact: true })),
        confirmations: (await listShownConfirmations(devaim.app)).map(({ message }) => message),
        signIn: await card.getByRole('button', { name: 'Sign in to ChatGPT', exact: true }).isVisible(),
        disconnect: await card.getByRole('button', { name: 'Disconnect ChatGPT', exact: true }).count(),
      },
      { isTitleFocused: true, confirmations: ['Disconnect openai?'], signIn: true, disconnect: 0 },
    );
  });

  it('keeps why the last change failed when the user cancels the sign-in dialog', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts() } });
    after(() => devaim.close());
    await devaim.app.evaluate(({ clipboard }) => {
      clipboard.readText = () => Promise.resolve('not a key');
    });
    await openModelProviders(devaim);
    await findProviderCard(devaim, 'Claude API').getByRole('button', { name: 'Paste key from clipboard' }).click();
    const reason = devaim.page.getByRole('alert').getByText('The clipboard does not hold an API key. Copy the key, then try again.');
    await reason.waitFor();

    // Twice: the window has handled the answer of the first dialog by the time the user opens the second.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await findProviderCard(devaim, 'ChatGPT').getByRole('button', { name: 'Sign in to ChatGPT', exact: true }).click();
      const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to ChatGPT' });
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await dialog.waitFor({ state: 'detached' });
    }

    assert.equal(await reason.isVisible(), true);
  });

  it('signs in to OpenRouter in the browser, and says that it waits for the browser meanwhile', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openModelProviders(devaim);
    const card = findProviderCard(devaim, 'OpenRouter');

    await card.getByRole('button', { name: 'Sign in with OpenRouter' }).click();

    await card.getByRole('button', { name: 'Waiting for your browser…' }).waitFor();
    await waitUntil(async () => (await listOpenedUrls(devaim.app)).length > 0);
    const [signInPage = ''] = await listOpenedUrls(devaim.app);
    // The browser follows the page of OpenRouter back to devaim, which gets the key.
    const page = await (await fetch(signInPage)).text();
    const hasKeychain = await devaim.app.evaluate(({ safeStorage }) => safeStorage.isEncryptionAvailable());
    if (hasKeychain) await card.getByText('API key', { exact: true }).waitFor();
    else
      await devaim.page
        .getByRole('alert')
        .getByText(/keychain is not available/i)
        .waitFor();
    await card
      .getByRole('button', { name: hasKeychain ? 'Sign in again to OpenRouter' : 'Sign in with OpenRouter', exact: true })
      .waitFor();
    assert.match(page, /devaim is connected to OpenRouter/);
  });

  it('reads the providers again each time the section shows, such as a sign-in made outside devaim', async () => {
    const accountsPath = createOpencodeAccounts();
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_OPENCODE_ACCOUNTS: accountsPath } });
    after(() => devaim.close());
    await openModelProviders(devaim);
    const card = findProviderCard(devaim, 'ChatGPT');
    await card.getByText('Not connected', { exact: true }).waitFor();

    fs.writeFileSync(accountsPath, JSON.stringify([SIGNED_IN_CHATGPT]));
    await showSettingsSection(devaim, 'Accounts');
    await showSettingsSection(devaim, 'Model providers');

    await card.getByText('Signed in', { exact: true }).waitFor();
  });
  it('names the switch of the free models by its label, and describes it by its hint, as the user approved', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openModelProviders(devaim);

    const freeModels = devaim.page.getByRole('switch', { name: 'OpenCode free models', exact: true });

    assert.match((await readAccessibleDescription(freeModels)) ?? '', /^They appear in every model list/);
  });

  it('keeps the focus on Paste key from clipboard when the paste fails, and the cards while it reads them again, as the user approved', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await devaim.app.evaluate(({ clipboard }) => {
      clipboard.readText = () => Promise.resolve('not a key');
    });
    await openModelProviders(devaim);
    const paste = findProviderCard(devaim, 'Claude API').getByRole('button', { name: 'Paste key from clipboard' });

    await paste.click();

    await devaim.page.getByRole('alert').getByText('The clipboard does not hold an API key. Copy the key, then try again.').waitFor();
    assert.equal(await waitForFocus(paste), true);
  });

  it('keeps the focus on the OpenRouter sign-in while it waits for the browser, and says it is unavailable, as the user approved', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openModelProviders(devaim);
    const card = findProviderCard(devaim, 'OpenRouter');

    await card.getByRole('button', { name: 'Sign in with OpenRouter' }).click();

    const waiting = card.getByRole('button', { name: 'Waiting for your browser…' });
    await waiting.waitFor();
    const whileWaiting = { isFocused: await waitForFocus(waiting), unavailable: await waiting.getAttribute('aria-disabled') };
    await waitUntil(async () => (await listOpenedUrls(devaim.app)).length > 0);
    const [signInPage = ''] = await listOpenedUrls(devaim.app);
    await fetch(signInPage);
    const button = card.getByRole('button', { name: /^Sign in (again to|with) OpenRouter$/ });
    await button.waitFor();
    assert.deepEqual(
      { whileWaiting, isFocusedOnceSignedIn: await waitForFocus(button) },
      { whileWaiting: { isFocused: true, unavailable: 'true' }, isFocusedOnceSignedIn: true },
    );
  });

  it('says why the project of Vertex AI was not saved, with Save busy meanwhile and the focus kept, as the user approved', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const userDataPath = path.join(devaim.rootPath, 'user-data');
    await openModelProviders(devaim);
    const save = devaim.page.getByRole('button', { name: 'Save the Vertex AI project', exact: true });
    await devaim.page.getByLabel('Project ID', { exact: true }).fill('acme-ai-platform');

    fs.chmodSync(userDataPath, 0o555);
    const releaseSave = await holdMainProcessCalls(devaim.app, 'updateSettings');
    let whileSaving: { isFocused: boolean; unavailable: string | null };
    try {
      await save.click();
      whileSaving = { isFocused: await waitForFocus(save), unavailable: await save.getAttribute('aria-disabled') };
      await releaseSave();
      await devaim.page
        .getByRole('alert')
        .getByText(/^EACCES: permission denied, open '.*settings\.json/)
        .waitFor();
    } finally {
      fs.chmodSync(userDataPath, 0o755);
    }

    assert.deepEqual(
      { whileSaving, isFocused: await waitForFocus(save), typed: await devaim.page.getByLabel('Project ID', { exact: true }).inputValue() },
      { whileSaving: { isFocused: true, unavailable: 'true' }, isFocused: true, typed: 'acme-ai-platform' },
    );
  });

  it('keeps what the user typed in the fields of Vertex AI when the section shows again, as the user approved', async () => {
    const devaim = await launchDevaim({ settings: { vertexLocation: 'us-east5' } });
    after(() => devaim.close());
    await openModelProviders(devaim);
    await devaim.page.getByLabel('Project ID', { exact: true }).fill('acme-ai-platform');

    await showSettingsSection(devaim, 'Accounts');
    await showSettingsSection(devaim, 'Model providers');

    assert.deepEqual(
      {
        projectId: await devaim.page.getByLabel('Project ID', { exact: true }).inputValue(),
        region: await devaim.page.getByLabel('Region', { exact: true }).inputValue(),
        saved: readSettings(devaim).vertexProjectId ?? '',
      },
      { projectId: 'acme-ai-platform', region: 'us-east5', saved: '' },
    );
  });
});
