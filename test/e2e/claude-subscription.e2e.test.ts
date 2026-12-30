import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Page } from 'playwright';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { answerNextConfirmation, launchDevaim, listShownConfirmations } from './support/launch-devaim.ts';
import { chooseProjectType, confirmNewProject, openNewProjectModels, sendToAgent, waitForAgent } from './support/project-steps.ts';
import { openSettingsSection } from './support/settings-steps.ts';
import { waitForFocus } from './support/wait-until.ts';

const CLAUDE_AGENT_SIGN_IN = {
  id: 'claude-agent',
  name: 'Claude Agent',
  connections: [{ type: 'credential', id: 'cred_claude', label: 'Claude Agent', method: 'external' }],
};

describe('Claude Code (via OpenCode)', () => {
  it('installs Claude Code, signs in and connects the agents from Settings → Model providers', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts() } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Model providers');
    const card = findClaudeSubscriptionCard(devaim.page);

    await card.getByRole('button', { name: 'Install Claude Code', exact: true }).click();
    await card.getByRole('button', { name: 'Sign in to Claude Code', exact: true }).click();
    await card.getByRole('button', { name: 'Connect Claude Code (via OpenCode)', exact: true }).click();

    await card.getByText('Connected', { exact: true }).waitFor();
    assert.deepEqual(
      {
        plan: await card.getByText('Plan: Max', { exact: true }).isVisible(),
        doneSteps: await card.getByRole('listitem').filter({ hasText: '(done)' }).count(),
      },
      { plan: true, doneSteps: 3 },
    );
  });

  it('announces the connection outside the card and moves the focus to the card', async () => {
    const devaim = await launchDevaim({
      claudeCode: 'signed-in',
      environment: { DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts() },
    });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Model providers');
    const card = findClaudeSubscriptionCard(devaim.page);

    await card.getByRole('button', { name: 'Connect Claude Code (via OpenCode)', exact: true }).click();

    await card.getByRole('listitem').filter({ hasText: '(done)' }).nth(2).waitFor();
    await devaim.page
      .getByRole('status')
      .filter({ hasText: /^Connected$/ })
      .waitFor({ state: 'attached' });
    await devaim.page.waitForFunction(() => document.activeElement?.textContent === 'Claude Code (via OpenCode)');
  });

  it('keeps the focus on Connect while the agents connect, and says it is unavailable, as the user approved', async () => {
    const probeHoldPath = createProbeHoldFile();
    const devaim = await launchDevaim({
      claudeCode: 'signed-in',
      environment: {
        DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts(),
        DEVAIM_FAKE_CLAUDE_PROBE_DELAY_MS: '0',
        DEVAIM_FAKE_CLAUDE_PROBE_HOLD: probeHoldPath,
      },
    });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Model providers');
    const card = findClaudeSubscriptionCard(devaim.page);

    await card.getByRole('button', { name: 'Connect Claude Code (via OpenCode)', exact: true }).click();

    const connecting = card.getByRole('button', { name: 'Connecting… to Claude Code (via OpenCode)', exact: true });
    await connecting.waitFor();
    const whileConnecting = { isFocused: await waitForFocus(connecting), unavailable: await connecting.getAttribute('aria-disabled') };
    fs.rmSync(probeHoldPath, { force: true });
    await card.getByRole('listitem').filter({ hasText: '(done)' }).nth(2).waitFor();
    assert.deepEqual(whileConnecting, { isFocused: true, unavailable: 'true' });
  });

  it('still shows the connection after the user leaves Model providers and comes back, then its outcome', async () => {
    const probeHoldPath = createProbeHoldFile();
    const devaim = await launchDevaim({
      claudeCode: 'signed-in',
      environment: {
        DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts(),
        DEVAIM_FAKE_CLAUDE_PROBE_DELAY_MS: '0',
        DEVAIM_FAKE_CLAUDE_PROBE_HOLD: probeHoldPath,
      },
    });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Model providers');
    await findClaudeSubscriptionCard(devaim.page).getByRole('button', { name: 'Connect Claude Code (via OpenCode)', exact: true }).click();

    await openSettingsSection(devaim, 'Accounts');
    await openSettingsSection(devaim, 'Model providers');

    const card = findClaudeSubscriptionCard(devaim.page);
    await card.getByRole('button', { name: 'Connecting… to Claude Code (via OpenCode)', exact: true }).waitFor();
    fs.rmSync(probeHoldPath, { force: true });
    await card.getByRole('listitem').filter({ hasText: '(done)' }).nth(2).waitFor();
  });

  it('disconnects the agents from Claude Code (via OpenCode) after a confirmation, and offers to connect them again', async () => {
    const devaim = await launchDevaim({
      claudeCode: 'signed-in',
      environment: { DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts([CLAUDE_AGENT_SIGN_IN]) },
    });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Model providers');
    const card = findClaudeSubscriptionCard(devaim.page);
    await answerNextConfirmation(devaim.app, true);

    await card.getByRole('button', { name: 'Disconnect Claude Code (via OpenCode)', exact: true }).click();

    await card.getByRole('button', { name: 'Connect Claude Code (via OpenCode)', exact: true }).waitFor();
    assert.deepEqual(
      (await listShownConfirmations(devaim.app)).map(({ message }) => message),
      ['Disconnect Claude Code (via OpenCode)?'],
    );
  });

  it('shows Signed out and offers to sign in when Claude Code was logged out after the connection', async () => {
    const devaim = await launchDevaim({
      claudeCode: 'signed-out',
      environment: { DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts([CLAUDE_AGENT_SIGN_IN]) },
    });
    after(() => devaim.close());

    await openSettingsSection(devaim, 'Model providers');

    const card = findClaudeSubscriptionCard(devaim.page);
    await card.getByText('Signed out', { exact: true }).waitFor();
    await card.getByRole('button', { name: 'Sign in to Claude Code', exact: true }).waitFor();
  });

  it('warns that Claude Code uses the ANTHROPIC_API_KEY of the environment of devaim instead of its saved login', async () => {
    const devaim = await launchDevaim({
      claudeCode: 'signed-in',
      environment: {
        ANTHROPIC_API_KEY: 'sk-ant-api03-from-the-shell-0123456789',
        DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts([CLAUDE_AGENT_SIGN_IN]),
      },
    });
    after(() => devaim.close());

    await openSettingsSection(devaim, 'Model providers');

    await findClaudeSubscriptionCard(devaim.page)
      .getByText('ANTHROPIC_API_KEY is set: Claude Code uses that key instead of its saved login.', { exact: true })
      .waitFor();
  });

  it('opens Settings → Accounts from the card, with the focus on Accounts & Import', async () => {
    const devaim = await launchDevaim({ claudeCode: 'signed-in' });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Model providers');

    await findClaudeSubscriptionCard(devaim.page).getByRole('button', { name: 'Log out of Claude Code in Accounts' }).click();

    await devaim.page.getByRole('heading', { name: 'Accounts', level: 2 }).waitFor();
    await devaim.page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Accounts & Import');
  });

  it('names the two Claude groups of the model list Claude API and Claude Code (via OpenCode)', async () => {
    const devaim = await launchDevaim({
      claudeCode: 'signed-in',
      environment: { DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts([CLAUDE_AGENT_SIGN_IN]) },
    });
    after(() => devaim.close());

    const modelSelect = await openNewProjectModels(devaim);

    await modelSelect.locator('optgroup[label="Claude Code (via OpenCode)"]').waitFor({ state: 'attached' });
    const groupLabels = await modelSelect.locator('optgroup').evaluateAll((groups) => groups.map((group) => group.getAttribute('label')));
    assert.deepEqual(groupLabels, ['Claude API', 'Claude Code (via OpenCode)', 'openai']);
  });

  it('runs the agent of a project on a model of Claude Code (via OpenCode), with the path of claude', async () => {
    const devaim = await launchDevaim({
      claudeCode: 'signed-in',
      environment: {
        DEVAIM_FAKE_OPENCODE_ACCOUNTS: createOpencodeAccounts([CLAUDE_AGENT_SIGN_IN]),
      },
    });
    after(() => devaim.close());
    const modelSelect = await openNewProjectModels(devaim, 'Bulk archive of board cards');
    await modelSelect
      .locator('optgroup[label="Claude Code (via OpenCode)"] option', { hasText: 'Opus 5.5' })
      .waitFor({ state: 'attached' });
    await modelSelect.selectOption('claude-agent/opus');
    await devaim.page.getByRole('dialog').getByRole('combobox', { name: 'Effort' }).selectOption('high');

    await chooseProjectType(devaim, { workTitle: 'Bulk archive of board cards', typeLabel: 'domain.projectTypes.feature.label' });
    await confirmNewProject(devaim);

    const agent = await waitForAgent(devaim.page);
    await agent.getByText('build · opus · high', { exact: true }).waitFor();
    await sendToAgent(devaim.page, 'Describe the launch.');
    await agent.getByText('Claude Code: ~/.local/bin/claude', { exact: true }).waitFor();
  });
});

function findClaudeSubscriptionCard(page: Page) {
  return page.getByRole('article', { name: 'Claude Code (via OpenCode)', exact: true });
}

function createOpencodeAccounts(accounts: unknown[] = []): string {
  const accountsPath = path.join(createTemporaryDirectory(), 'opencode-accounts.json');
  fs.writeFileSync(accountsPath, JSON.stringify(accounts));
  return accountsPath;
}

function createProbeHoldFile(): string {
  const holdPath = path.join(createTemporaryDirectory(), 'claude-probe.hold');
  fs.writeFileSync(holdPath, '');
  return holdPath;
}
