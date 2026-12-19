import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { type DevaimSession, answerNextConfirmation, launchDevaim, listShownConfirmations } from './support/launch-devaim.ts';
import { countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { openSettingsSection, showSettingsSection } from './support/settings-steps.ts';
import { waitUntil } from './support/wait-until.ts';

const CLAUDE_DETAILS = 'demo@acme.dev · Acme · Max plan';
const SAVED_PLACEHOLDER = 'Saved. Type a new value to replace it.';

describe('Settings → Accounts', () => {
  it('shows each account, and reads them again each time the section shows', async () => {
    const devaim = await launchDevaim({ claudeCode: 'signed-in' });
    after(() => devaim.close());

    await openSettingsSection(devaim, 'Accounts');

    for (const details of [
      CLAUDE_DETAILS,
      '@demo-user',
      'demo@acme.dev (active)',
      'demo (demo@example.com)',
      'Demo User (@demo)',
      `demo@example.com on ${devaim.services.confluenceUrl}`,
    ]) {
      await devaim.page.getByText(details, { exact: true }).waitFor();
    }
    const countReads = await countMainProcessCalls(devaim.app, 'fetchAccounts');

    const readsPerShow: number[] = [];
    for (let show = 1; show <= 2; show += 1) {
      await showSettingsSection(devaim, 'Appearance');
      await showSettingsSection(devaim, 'Accounts');
      await waitUntil(async () => (await countReads()) >= show);
      readsPerShow.push(await countReads());
    }

    assert.deepEqual(readsPerShow, [1, 2]);
  });

  it('signs in to Claude Code in a terminal, then shows the account', async () => {
    const devaim = await launchDevaim({ claudeCode: 'signed-out' });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Accounts');
    await devaim.page.getByText('Signed out', { exact: true }).waitFor();

    await devaim.page.getByRole('button', { name: 'Log in', exact: true }).click();

    const terminal = findTerminal(devaim);
    await terminal.getByText('Follow the steps to sign in to Claude.', { exact: true }).waitFor();
    await terminal.getByRole('status').filter({ hasText: 'The process ended with code 0.' }).waitFor({ state: 'attached' });
    await devaim.page.getByText(CLAUDE_DETAILS, { exact: true }).waitFor();
    assert.equal(await devaim.page.getByRole('button', { name: 'Log out', exact: true }).isVisible(), true);
  });

  it('gives the keyboard focus to the terminal of a sign-in, says how it ended and reads the accounts again', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_GH_SIGNED_OUT: '1' } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Accounts');
    await devaim.page.getByText('Signed out', { exact: true }).waitFor();
    const countReads = await countMainProcessCalls(devaim.app, 'fetchAccounts');

    await devaim.page.getByRole('button', { name: 'Log in', exact: true }).click();

    const terminal = findTerminal(devaim);
    await terminal.getByText('Follow the steps to sign in to GitHub.', { exact: true }).waitFor();
    await terminal.getByRole('button', { name: 'Restart', exact: true }).waitFor();
    await waitUntil(async () => (await countReads()) === 1);
    assert.deepEqual(
      {
        status: await terminal
          .getByRole('status')
          .filter({ hasText: /The process ended with code \d+\./ })
          .count(),
        isInputFocused: await terminal.getByRole('textbox').evaluate((input) => input === document.activeElement),
        reads: await countReads(),
      },
      { status: 1, isInputFocused: true, reads: 1 },
    );
  });

  it('logs out of Claude Code only once the user confirms', async () => {
    const devaim = await launchDevaim({ claudeCode: 'signed-in' });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Accounts');
    await devaim.page.getByText(CLAUDE_DETAILS, { exact: true }).waitFor();
    await answerNextConfirmation(devaim.app, false);

    await devaim.page.getByRole('button', { name: 'Log out', exact: true }).click();

    await waitUntil(async () => (await listShownConfirmations(devaim.app)).length === 1);
    await devaim.page.getByText(CLAUDE_DETAILS, { exact: true }).waitFor();
    await answerNextConfirmation(devaim.app, true);
    await devaim.page.getByRole('button', { name: 'Log out', exact: true }).click();
    await devaim.page.getByRole('button', { name: 'Log in', exact: true }).waitFor();
    assert.deepEqual(
      {
        confirmations: (await listShownConfirmations(devaim.app)).map(({ message }) => message),
        status: await devaim.page.getByText('Signed out', { exact: true }).isVisible(),
        details: await devaim.page.getByText(CLAUDE_DETAILS, { exact: true }).count(),
      },
      { confirmations: ['Log out of Claude Code?'], status: true, details: 0 },
    );
  });

  it('saves the Confluence site and email without the spaces around them, and shows the account configured at once', async () => {
    const devaim = await launchDevaim({ settings: { confluenceSiteUrl: '', confluenceEmail: '' } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Accounts');
    await devaim.page.getByText('Not configured', { exact: true }).waitFor();
    const siteUrl = devaim.page.getByLabel('Confluence site URL', { exact: true });
    const email = devaim.page.getByLabel('Confluence email', { exact: true });
    await siteUrl.fill(`  ${devaim.services.confluenceUrl}  `);
    await email.fill(' demo@example.com ');

    await email.press('Enter');

    await devaim.page.getByRole('status').filter({ hasText: 'Saved.' }).waitFor();
    const { confluenceSiteUrl, confluenceEmail } = readStoredSettings(devaim);
    assert.deepEqual(
      {
        stored: { confluenceSiteUrl, confluenceEmail },
        shown: { siteUrl: await siteUrl.inputValue(), email: await email.inputValue() },
        account: await devaim.page.getByText(`demo@example.com on ${devaim.services.confluenceUrl}`, { exact: true }).isVisible(),
      },
      {
        stored: { confluenceSiteUrl: devaim.services.confluenceUrl, confluenceEmail: 'demo@example.com' },
        shown: { siteUrl: devaim.services.confluenceUrl, email: 'demo@example.com' },
        account: true,
      },
    );
  });

  it('says which tokens are saved, without showing them', async () => {
    const devaim = await launchDevaim({ environment: { TRELLO_TOKEN: '' } });
    after(() => devaim.close());

    await openSettingsSection(devaim, 'Accounts');

    const figmaToken = devaim.page.getByLabel('Figma personal access token', { exact: true });
    const trelloToken = devaim.page.getByLabel('Trello token', { exact: true });
    await figmaToken.waitFor();
    assert.deepEqual(
      {
        figma: {
          value: await figmaToken.inputValue(),
          placeholder: await figmaToken.getAttribute('placeholder'),
          type: await figmaToken.getAttribute('type'),
        },
        trello: { value: await trelloToken.inputValue(), placeholder: (await trelloToken.getAttribute('placeholder')) ?? '' },
      },
      { figma: { value: '', placeholder: SAVED_PLACEHOLDER, type: 'password' }, trello: { value: '', placeholder: '' } },
    );
  });

  it('says a token is saved only once the settings hold it', async () => {
    const devaim = await launchDevaim({ environment: { TRELLO_TOKEN: '' } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Accounts');
    const apiKey = devaim.page.getByLabel('Trello API key', { exact: true });
    await apiKey.fill('other-key');

    await apiKey.press('Enter');

    await devaim.page.getByRole('status').filter({ hasText: 'Saved.' }).waitFor();
    assert.equal((await devaim.page.getByLabel('Trello token', { exact: true }).getAttribute('placeholder')) ?? '', '');
  });

  it('keeps the cards and what the user typed while it reads the accounts again', async () => {
    const devaim = await launchDevaim({ claudeCode: 'signed-in' });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Accounts');
    await devaim.page.getByText(CLAUDE_DETAILS, { exact: true }).waitFor();
    const apiKey = devaim.page.getByLabel('Trello API key', { exact: true });
    await apiKey.fill('typed-key');
    // Counted as they reach the main process, before they are held.
    const release = await holdMainProcessCalls(devaim.app, 'fetchAccounts');
    const countReads = await countMainProcessCalls(devaim.app, 'fetchAccounts');

    await showSettingsSection(devaim, 'Appearance');
    await showSettingsSection(devaim, 'Accounts');

    await waitUntil(async () => (await countReads()) === 1);
    const whileReading = {
      details: await devaim.page.getByText(CLAUDE_DETAILS, { exact: true }).isVisible(),
      loading: await devaim.page.getByText('Loading your accounts…').count(),
      typed: await apiKey.inputValue(),
    };
    await release();
    assert.deepEqual(whileReading, { details: true, loading: 0, typed: 'typed-key' });
  });

  it('says Log out is unavailable while the log-out runs', async () => {
    const devaim = await launchDevaim({ claudeCode: 'signed-in' });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Accounts');
    const logOut = devaim.page.getByRole('button', { name: 'Log out', exact: true });
    await logOut.waitFor();
    await answerNextConfirmation(devaim.app, false);
    const release = await holdMainProcessCalls(devaim.app, 'logOutOfClaudeCode');

    await logOut.click();

    await waitUntil(async () => (await logOut.getAttribute('aria-disabled')) === 'true');
    const whileLoggingOut = await logOut.getAttribute('aria-disabled');
    await release();
    await waitUntil(async () => (await logOut.getAttribute('aria-disabled')) === null);
    assert.deepEqual(
      { whileLoggingOut, afterwards: await logOut.getAttribute('aria-disabled') },
      { whileLoggingOut: 'true', afterwards: null },
    );
  });

  it('says why the settings could not be saved, and keeps what the user typed', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Accounts');
    const apiKey = devaim.page.getByLabel('Trello API key', { exact: true });
    await apiKey.fill('other-key');
    const userDataPath = path.join(devaim.rootPath, 'user-data');
    fs.chmodSync(userDataPath, 0o555);
    try {
      await apiKey.press('Enter');

      await devaim.page.getByRole('status').filter({ hasText: 'EACCES' }).waitFor();
      assert.equal(await apiKey.inputValue(), 'other-key');
    } finally {
      fs.chmodSync(userDataPath, 0o755);
    }
  });
});

function findTerminal(devaim: DevaimSession) {
  return devaim.page.getByRole('region', { name: 'Terminal', exact: true });
}

function readStoredSettings(devaim: DevaimSession): { confluenceSiteUrl?: string; confluenceEmail?: string } {
  return JSON.parse(fs.readFileSync(path.join(devaim.rootPath, 'user-data', 'settings.json'), 'utf8')) as {
    confluenceSiteUrl?: string;
    confluenceEmail?: string;
  };
}
