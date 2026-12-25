import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { type DevaimSession, launchDevaim, listOpenedUrls } from './support/launch-devaim.ts';
import { answerMainProcessCalls, countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

// The dialogs of Settings → Model providers that sign in to a provider or take its key. The fake OpenCode offers
// ChatGPT a sign-in in the browser, whose page also takes a pasted code, or an API key, and GitHub Copilot a form, then
// a device code. A sign-in in the browser ends on its own after 250 ms, unless DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS
// says never.

async function openModelProviders(environment: Record<string, string> = {}): Promise<DevaimSession> {
  const accounts = path.join(createTemporaryDirectory(), 'accounts.json');
  fs.writeFileSync(accounts, '[]');
  const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_OPENCODE_ACCOUNTS: accounts, ...environment } });
  after(() => devaim.close());
  await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
  await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Model providers' }).click();
  return devaim;
}

function findProviderCard(devaim: DevaimSession, name: string) {
  return devaim.page.getByRole('article', { name, exact: true });
}

function findSignIn(devaim: DevaimSession, provider: string) {
  return findProviderCard(devaim, provider).getByRole('button', { name: `Sign in to ${provider}`, exact: true });
}

describe('the dialogs of the model providers', () => {
  it('says why the sign-in methods could not be read, then that OpenCode has none, and gives the focus back on Close', async () => {
    const devaim = await openModelProviders();
    await answerMainProcessCalls(devaim.app, 'fetchProviderSignInMethods', [{ error: 'OpenCode did not answer.' }, { value: [] }]);
    const signIn = findSignIn(devaim, 'ChatGPT');
    await signIn.click();

    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to ChatGPT' });
    await dialog.getByRole('alert').getByText('OpenCode did not answer.', { exact: true }).waitFor();
    const tryAgain = dialog.getByRole('button', { name: 'Try again' });
    assert.equal(await waitForFocus(tryAgain), true);
    await tryAgain.click();
    await dialog.getByRole('alert').getByText('OpenCode has no sign-in method for ChatGPT.', { exact: true }).waitFor();
    const close = dialog.getByRole('button', { name: 'Close', exact: true });
    assert.equal(await waitForFocus(close), true);
    await close.click();

    await dialog.waitFor({ state: 'detached' });
    assert.equal(await waitForFocus(signIn), true);
  });

  it('reads the sign-in methods again on Try again, and goes from the form of a method back to the methods on Cancel', async () => {
    const devaim = await openModelProviders();
    await answerMainProcessCalls(devaim.app, 'fetchProviderSignInMethods', [{ error: 'OpenCode did not answer.' }]);
    const signIn = findSignIn(devaim, 'ChatGPT');
    await signIn.click();
    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to ChatGPT' });
    await dialog.getByRole('button', { name: 'Try again' }).click();

    const firstMethod = dialog.getByRole('button', { name: 'Sign in with ChatGPT' });
    assert.equal(await waitForFocus(firstMethod), true);
    assert.equal(await dialog.getByRole('alert').count(), 0);
    await dialog.getByRole('button', { name: 'API key', exact: true }).click();
    assert.equal(await waitForFocus(dialog.getByLabel('API key')), true);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await waitForFocus(firstMethod), true);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

    await dialog.waitFor({ state: 'detached' });
    assert.equal(await waitForFocus(signIn), true);
  });

  it('asks for a required field of a sign-in form left empty or blank, gives it the focus, and starts nothing', async () => {
    const devaim = await openModelProviders();
    const starts = await countMainProcessCalls(devaim.app, 'startProviderOAuthSignIn');
    await findSignIn(devaim, 'GitHub Copilot').click();
    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to GitHub Copilot' });
    const deployment = dialog.getByLabel('Select GitHub deployment type');
    assert.equal(await waitForFocus(deployment), true);
    await deployment.selectOption('enterprise');
    const url = dialog.getByLabel('Enter your GitHub Enterprise URL or domain');

    await dialog.getByRole('button', { name: 'Continue' }).click();
    assert.equal(await waitForFocus(url), true);
    await url.fill('   ');
    await dialog.getByRole('button', { name: 'Continue' }).click();

    await dialog.getByRole('alert').getByText('Enter Enter your GitHub Enterprise URL or domain.', { exact: true }).waitFor();
    assert.equal(await waitForFocus(url), true);
    assert.equal(await starts(), 0);
  });

  it('keeps the answers of a sign-in form when the user tries again after the sign-in failed', async () => {
    const devaim = await openModelProviders();
    await answerMainProcessCalls(devaim.app, 'pollProviderOAuthSignIn', [
      { value: { status: 'failed', message: 'GitHub refused the device code.' } },
    ]);
    await findSignIn(devaim, 'GitHub Copilot').click();
    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to GitHub Copilot' });
    const deployment = dialog.getByLabel('Select GitHub deployment type');
    await deployment.selectOption('enterprise');
    const url = dialog.getByLabel('Enter your GitHub Enterprise URL or domain');
    await url.fill('acme.ghe.com');
    await dialog.getByRole('button', { name: 'Continue' }).click();

    await dialog.getByRole('alert').getByText('GitHub refused the device code.', { exact: true }).waitFor();
    const tryAgain = dialog.getByRole('button', { name: 'Try again' });
    assert.equal(await waitForFocus(tryAgain), true);
    await tryAgain.click();

    await url.waitFor();
    assert.deepEqual(
      { deployment: await deployment.inputValue(), url: await url.inputValue(), alerts: await dialog.getByRole('alert').count() },
      { deployment: 'enterprise', url: 'acme.ghe.com', alerts: 0 },
    );
    assert.deepEqual(await listOpenedUrls(devaim.app), ['https://acme.ghe.com/login/device']);
  });

  it('says why a sign-in could not start, then that it expired, and starts it again each time on Try again', async () => {
    const devaim = await openModelProviders({ DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: 'never' });
    await answerMainProcessCalls(devaim.app, 'startProviderOAuthSignIn', [{ error: 'OpenCode could not start the sign-in.' }]);
    await answerMainProcessCalls(devaim.app, 'pollProviderOAuthSignIn', [{ value: { status: 'expired' } }]);
    await findSignIn(devaim, 'ChatGPT').click();
    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to ChatGPT' });
    await dialog.getByRole('button', { name: 'Sign in with ChatGPT' }).click();

    await dialog.getByRole('alert').getByText('OpenCode could not start the sign-in.', { exact: true }).waitFor();
    const tryAgain = dialog.getByRole('button', { name: 'Try again' });
    assert.equal(await waitForFocus(tryAgain), true);
    await tryAgain.click();
    await dialog.getByRole('alert').getByText('The sign-in session expired. Try again.', { exact: true }).waitFor();
    assert.equal(await waitForFocus(tryAgain), true);
    await tryAgain.click();

    await dialog.getByRole('button', { name: 'Complete sign-in' }).waitFor();
    assert.equal(await dialog.getByRole('alert').count(), 0);
    const page = 'https://auth.example.test/openai/chatgpt-token-sharing';
    assert.deepEqual(await listOpenedUrls(devaim.app), [page, page]);
  });

  it('completes a sign-in with a pasted code, and leaves the focus on the button of the card', async () => {
    const devaim = await openModelProviders({ DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: 'never' });
    const card = findProviderCard(devaim, 'ChatGPT');
    await findSignIn(devaim, 'ChatGPT').click();
    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to ChatGPT' });
    await dialog.getByRole('button', { name: 'Sign in with ChatGPT' }).click();
    assert.equal(await waitForFocus(dialog.getByRole('button', { name: 'Open sign-in page' })), true);

    await dialog.getByLabel('Authorization code or redirect URL').fill('code-123');
    await dialog.getByRole('button', { name: 'Complete sign-in' }).click();

    await dialog.waitFor({ state: 'detached' });
    await card.getByText('Signed in', { exact: true }).waitFor();
    assert.equal(await waitForFocus(card.getByRole('button', { name: 'Sign in again to ChatGPT', exact: true })), true);
  });

  it('cancels the sign-in in OpenCode when the user closes the dialog with Escape while it waits for the browser', async () => {
    const devaim = await openModelProviders({ DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: 'never' });
    const cancels = await countMainProcessCalls(devaim.app, 'cancelProviderOAuthSignIn');
    const signIn = findSignIn(devaim, 'ChatGPT');
    await signIn.click();
    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to ChatGPT' });
    await dialog.getByRole('button', { name: 'Sign in with ChatGPT' }).click();
    await dialog.getByRole('button', { name: 'Complete sign-in' }).waitFor();

    await devaim.page.keyboard.press('Escape');

    await dialog.waitFor({ state: 'detached' });
    await waitUntil(async () => (await cancels()) > 0);
    assert.equal(await cancels(), 1);
    assert.equal(await waitForFocus(signIn), true);
  });

  it('copies the device code, and opens the sign-in page again, saying why when it cannot', async () => {
    const devaim = await openModelProviders({ DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: 'never' });
    await answerMainProcessCalls(devaim.app, 'openExternal', [{ error: 'No browser opens this page.' }]);
    await findSignIn(devaim, 'GitHub Copilot').click();
    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to GitHub Copilot' });
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await dialog.getByText('DEMO-1234', { exact: true }).waitFor();
    const copy = dialog.getByRole('button', { name: 'Copy code' });
    assert.equal(await waitForFocus(copy), true);

    await copy.click();
    await dialog.getByRole('button', { name: 'Copied', exact: true }).waitFor();
    assert.equal(await devaim.app.evaluate(({ clipboard }) => clipboard.readText()), 'DEMO-1234');
    const openPage = dialog.getByRole('button', { name: 'Open sign-in page' });
    await openPage.click();
    await dialog.getByRole('alert').getByText('No browser opens this page.', { exact: true }).waitFor();
    await openPage.click();

    await waitUntil(async () => (await listOpenedUrls(devaim.app)).length > 1);
    assert.deepEqual(await listOpenedUrls(devaim.app), ['https://github.com/login/device', 'https://github.com/login/device']);
  });

  it('says why OpenCode refused a key given in the sign-in dialog, and keeps the dialog open', async () => {
    const devaim = await openModelProviders();
    await findSignIn(devaim, 'ChatGPT').click();
    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to ChatGPT' });
    await dialog.getByRole('button', { name: 'API key', exact: true }).click();

    await dialog.getByLabel('API key').fill('   ');
    await dialog.getByRole('button', { name: 'Save key' }).click();

    await dialog.getByRole('alert').getByText('Enter a valid API key.', { exact: true }).waitFor();
    assert.equal(await dialog.getByLabel('API key').inputValue(), '   ');
  });

  it('gives the focus to the field of the key dialog, opens the page of a key, and gives the focus back on Escape', async () => {
    const devaim = await openModelProviders();
    const enterKey = findProviderCard(devaim, 'Claude API').getByRole('button', { name: 'Enter key for Claude API', exact: true });
    await enterKey.click();
    const dialog = devaim.page.getByRole('dialog', { name: 'API key for Claude API' });
    assert.equal(await waitForFocus(dialog.getByLabel('API key')), true);

    await dialog.getByRole('button', { name: 'Get a key' }).click();
    await waitUntil(async () => (await listOpenedUrls(devaim.app)).length > 0);
    await devaim.page.keyboard.press('Escape');

    await dialog.waitFor({ state: 'detached' });
    assert.equal(await waitForFocus(enterKey), true);
    assert.deepEqual(await listOpenedUrls(devaim.app), ['https://console.anthropic.com/settings/keys']);
  });

  it('says why a step of the sign-in failed above the buttons of the dialog, as the user approved', async () => {
    const devaim = await openModelProviders();
    await answerMainProcessCalls(devaim.app, 'fetchProviderSignInMethods', [{ error: 'OpenCode did not answer.' }]);
    await findSignIn(devaim, 'ChatGPT').click();
    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to ChatGPT' });

    const alert = dialog.getByRole('alert');
    await alert.getByText('OpenCode did not answer.', { exact: true }).waitFor();

    const [alertBox, buttonBox] = await Promise.all([alert.boundingBox(), dialog.getByRole('button', { name: 'Try again' }).boundingBox()]);
    assert.equal((alertBox?.y ?? Infinity) + (alertBox?.height ?? 0) <= (buttonBox?.y ?? 0), true);
  });

  it('keeps the focus on Save key of the key dialog while it saves, then when the key is refused, as the user approved', async () => {
    const devaim = await openModelProviders();
    await findProviderCard(devaim, 'Claude API').getByRole('button', { name: 'Enter key for Claude API', exact: true }).click();
    const dialog = devaim.page.getByRole('dialog', { name: 'API key for Claude API' });
    await dialog.getByLabel('API key').fill('short');
    const release = await holdMainProcessCalls(devaim.app, 'saveProviderKey');
    const save = dialog.getByRole('button', { name: 'Save key' });

    await save.click();
    await waitUntil(async () => (await save.getAttribute('aria-disabled')) === 'true');
    const whileSaving = { busy: await save.getAttribute('aria-disabled'), focused: await waitForFocus(save) };
    await release();

    await dialog.getByRole('alert').getByText('Enter a valid API key.', { exact: true }).waitFor();
    assert.deepEqual(
      { whileSaving, busy: await save.getAttribute('aria-disabled'), focused: await waitForFocus(save) },
      { whileSaving: { busy: 'true', focused: true }, busy: null, focused: true },
    );
  });

  it('keeps the focus on Complete sign-in while the code is sent, then when it is refused, as the user approved', async () => {
    const devaim = await openModelProviders({ DEVAIM_FAKE_OAUTH_COMPLETE_DELAY_MS: 'never' });
    await answerMainProcessCalls(devaim.app, 'completeProviderOAuthSignIn', [{ error: 'The code is not valid.' }]);
    const release = await holdMainProcessCalls(devaim.app, 'completeProviderOAuthSignIn');
    await findSignIn(devaim, 'ChatGPT').click();
    const dialog = devaim.page.getByRole('dialog', { name: 'Sign in to ChatGPT' });
    await dialog.getByRole('button', { name: 'Sign in with ChatGPT' }).click();
    await dialog.getByLabel('Authorization code or redirect URL').fill('code-123');
    const complete = dialog.getByRole('button', { name: 'Complete sign-in' });

    await complete.click();
    await waitUntil(async () => (await complete.getAttribute('aria-disabled')) === 'true');
    const whileSending = { busy: await complete.getAttribute('aria-disabled'), focused: await waitForFocus(complete) };
    await release();

    await dialog.getByRole('alert').getByText('The code is not valid.', { exact: true }).waitFor();
    assert.deepEqual(
      { whileSending, busy: await complete.getAttribute('aria-disabled'), focused: await waitForFocus(complete) },
      { whileSending: { busy: 'true', focused: true }, busy: null, focused: true },
    );
  });
});
