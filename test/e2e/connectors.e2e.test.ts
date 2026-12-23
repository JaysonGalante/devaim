import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { generateProject } from '#test-support/generators/project.ts';
import { answerNextConfirmation, type DevaimSession, launchDevaim, listShownConfirmations } from './support/launch-devaim.ts';
import { answerMainProcessCalls, countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { openSettingsSection, showSettingsSection } from './support/settings-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

function writeGlobalOpencodeConfig(rootPath: string, content: unknown, fileName = 'opencode.json'): string {
  const configDirectory = path.join(rootPath, 'home', '.config', 'opencode');
  fs.mkdirSync(configDirectory, { recursive: true });
  const configPath = path.join(configDirectory, fileName);
  fs.writeFileSync(configPath, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  return configPath;
}

describe('Connectors editing and deletion', () => {
  it('edits and renames a global connector, validates fields, preserves hidden keys and order, updates disabled project connectors, and restores focus', async () => {
    const project = generateProject({
      type: 'bug',
      disabledConnectors: ['cli:gh', 'mcp:opencode:sentry'],
    });
    const devaim = await launchDevaim({ userDataFiles: { 'projects.json': [project] } });
    after(() => devaim.close());
    const configPath = writeGlobalOpencodeConfig(devaim.rootPath, {
      model: 'anthropic/claude-opus-5-5',
      mcp: {
        first: { type: 'remote', url: 'https://first.example/mcp' },
        sentry: {
          type: 'remote',
          url: 'https://mcp.sentry.dev/mcp',
          headers: { Authorization: 'Bearer secret' },
          enabled: false,
          timeout: 5000,
        },
        last: { type: 'local', command: ['npx', '-y', 'last-mcp'] },
      },
    });

    await openSettingsSection(devaim, 'Connectors');
    const serverList = devaim.page.getByRole('region', { name: 'MCP servers' });
    const editSentryButton = serverList.getByRole('button', { name: 'Edit sentry', exact: true });
    await editSentryButton.waitFor();
    await serverList.getByRole('button', { name: 'Delete sentry', exact: true }).waitFor();

    await editSentryButton.click();
    const editName = serverList.getByLabel('Name', { exact: true });
    const editTarget = serverList.getByLabel('URL or command');
    assert.deepEqual(
      {
        nameValue: await editName.inputValue(),
        targetValue: await editTarget.inputValue(),
        isNameFocused: await editName.evaluate((element) => element === document.activeElement),
      },
      { nameValue: 'sentry', targetValue: 'https://mcp.sentry.dev/mcp', isNameFocused: true },
    );

    await editName.fill('first');
    await serverList.getByRole('button', { name: 'Save' }).click();
    await serverList.getByRole('alert').getByText('The OpenCode config already has a server named first.').waitFor();
    assert.deepEqual(
      {
        nameInvalid: await editName.getAttribute('aria-invalid'),
        isNameFocused: await editName.evaluate((element) => element === document.activeElement),
      },
      { nameInvalid: 'true', isNameFocused: true },
    );

    await editName.fill('sentry');
    await editTarget.fill('mcp.sentry.dev/mcp');
    await serverList.getByRole('button', { name: 'Save' }).click();
    await serverList.getByRole('alert').getByText('mcp.sentry.dev/mcp looks like a web address.', { exact: false }).waitFor();
    assert.equal(await editTarget.getAttribute('aria-invalid'), 'true');
    assert.equal(await editTarget.evaluate((element) => element === document.activeElement), true);

    await serverList.getByRole('button', { name: 'Cancel' }).click();
    await editSentryButton.waitFor();
    assert.equal(await editSentryButton.evaluate((element) => element === document.activeElement), true);

    await editSentryButton.click();
    await editName.fill('sentry-prod');
    await editTarget.fill('https://sentry.acme.dev/mcp');
    await serverList.getByRole('button', { name: 'Save' }).click();

    const editRenamedButton = serverList.getByRole('button', { name: 'Edit sentry-prod', exact: true });
    await editRenamedButton.waitFor();
    await devaim.page
      .getByRole('status')
      .getByText(
        'Saved sentry-prod. Running agents keep their current connectors. The change applies the next time an agent or review starts.',
      )
      .waitFor();
    assert.equal(await editRenamedButton.evaluate((element) => element === document.activeElement), true);

    const savedConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      model: string;
      mcp: Record<string, unknown>;
    };
    assert.deepEqual(savedConfig, {
      model: 'anthropic/claude-opus-5-5',
      mcp: {
        first: { type: 'remote', url: 'https://first.example/mcp' },
        'sentry-prod': {
          type: 'remote',
          url: 'https://sentry.acme.dev/mcp',
          headers: { Authorization: 'Bearer secret' },
          enabled: false,
          timeout: 5000,
        },
        last: { type: 'local', command: ['npx', '-y', 'last-mcp'] },
      },
    });
    assert.deepEqual(Object.keys(savedConfig.mcp), ['first', 'sentry-prod', 'last']);
    assert.deepEqual(devaim.fetchProjectByTitle(project.issue.title).disabledConnectors, ['cli:gh', 'mcp:opencode:sentry-prod']);
  });

  it('deletes a connector after confirmation, restores Add on a recommended connector, drops it from projects, and moves focus to the list', async () => {
    const project = generateProject({
      type: 'bug',
      disabledConnectors: ['mcp:opencode:playwright', 'cli:gh'],
    });
    const devaim = await launchDevaim({ userDataFiles: { 'projects.json': [project] } });
    after(() => devaim.close());
    const configPath = writeGlobalOpencodeConfig(devaim.rootPath, {
      mcp: {
        playwright: { type: 'local', command: ['npx', '-y', '@playwright/mcp'] },
        sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' },
      },
    });

    await openSettingsSection(devaim, 'Connectors');
    const serverList = devaim.page.getByRole('region', { name: 'MCP servers' });
    const playwrightItem = devaim.page.getByRole('listitem').filter({ hasText: 'Browser (Playwright)' });
    await playwrightItem.getByText('Added', { exact: true }).waitFor();

    await answerNextConfirmation(devaim.app, false);
    const deletePlaywright = serverList.getByRole('button', { name: 'Delete playwright', exact: true });
    await deletePlaywright.click();
    assert.deepEqual(
      (await listShownConfirmations(devaim.app)).map(({ message }) => message),
      ['Delete the connector "playwright"?'],
    );
    await deletePlaywright.waitFor();

    await answerNextConfirmation(devaim.app, true);
    await deletePlaywright.click();
    await devaim.page
      .getByRole('status')
      .getByText(
        'Deleted playwright. Running agents keep their current connectors. The change applies the next time an agent or review starts.',
      )
      .waitFor();
    await playwrightItem.getByRole('button', { name: 'Add', exact: true }).waitFor();
    assert.deepEqual(devaim.fetchProjectByTitle(project.issue.title).disabledConnectors, ['cli:gh']);
    assert.equal(await serverList.evaluate((list) => list.contains(document.activeElement)), true);

    await answerNextConfirmation(devaim.app, true);
    await serverList.getByRole('button', { name: 'Delete sentry', exact: true }).click();
    await serverList.getByText('No MCP server yet.').waitFor();
    assert.equal(await serverList.evaluate((list) => list === document.activeElement), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(configPath, 'utf8')), {});
  });

  it('hides Edit and Delete on Claude Code and project config connectors and shows where they are defined', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    writeGlobalOpencodeConfig(devaim.rootPath, {
      mcp: { 'global-tool': { type: 'remote', url: 'https://global.example/mcp' } },
    });
    const repoConfigPath = path.join(devaim.repoPath, 'opencode.json');
    fs.writeFileSync(repoConfigPath, JSON.stringify({ mcp: { 'repo-tool': { type: 'remote', url: 'https://repo.example/mcp' } } }));
    fs.writeFileSync(
      path.join(devaim.rootPath, 'home', '.claude.json'),
      JSON.stringify({ mcpServers: { 'claude-tool': { type: 'http', url: 'https://claude.example/mcp' } } }),
    );

    await openSettingsSection(devaim, 'Connectors');
    const serverList = devaim.page.getByRole('region', { name: 'MCP servers' });
    const globalCard = serverList.getByRole('article').filter({ has: devaim.page.getByRole('heading', { name: 'global-tool' }) });
    const repoCard = serverList.getByRole('article').filter({ has: devaim.page.getByRole('heading', { name: 'repo-tool' }) });
    const claudeCard = serverList.getByRole('article').filter({ has: devaim.page.getByRole('heading', { name: 'claude-tool' }) });
    await globalCard.waitFor();
    await repoCard.waitFor();
    await claudeCard.waitFor();

    assert.deepEqual(
      {
        globalButtons: await globalCard.getByRole('button').allTextContents(),
        repoButtons: await repoCard.getByRole('button').allTextContents(),
        claudeButtons: await claudeCard.getByRole('button').allTextContents(),
        repoHint: await repoCard.getByText(/^Defined in /).textContent(),
        claudeHint: await claudeCard.getByText(/^From your Claude Code config/).textContent(),
      },
      {
        globalButtons: ['Log in', 'Edit', 'Delete'],
        repoButtons: ['Log in'],
        claudeButtons: [],
        repoHint: `Defined in ${repoConfigPath}. Change it there.`,
        claudeHint: 'From your Claude Code config. Change it in Claude Code.',
      },
    );
  });

  it('shows the file path and entry to change or remove when the global config has comments', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const commented =
      '{\n  // keep this comment\n  "mcp": {\n    "sentry": { "type": "remote", "url": "https://mcp.sentry.dev/mcp" }\n  }\n}\n';
    const configPath = writeGlobalOpencodeConfig(devaim.rootPath, commented, 'opencode.jsonc');

    await openSettingsSection(devaim, 'Connectors');
    const serverList = devaim.page.getByRole('region', { name: 'MCP servers' });
    await serverList.getByRole('button', { name: 'Edit sentry', exact: true }).click();
    await serverList.getByLabel('URL or command').fill('https://sentry.acme.dev/mcp');
    await serverList.getByRole('button', { name: 'Save' }).click();

    await serverList
      .getByRole('alert')
      .getByText(
        `${configPath} has comments, so devaim did not change it. Replace "sentry" under "mcp" by hand with: "sentry": {"type":"remote","url":"https://sentry.acme.dev/mcp"}`,
      )
      .waitFor();
    assert.equal(await serverList.getByRole('form').evaluate((form) => form.contains(document.activeElement)), true);

    await serverList.getByRole('button', { name: 'Cancel' }).click();
    await answerNextConfirmation(devaim.app, true);
    await serverList.getByRole('button', { name: 'Delete sentry', exact: true }).click();

    await devaim.page
      .getByRole('alert')
      .getByText(`${configPath} has comments, so devaim did not change it. Remove "sentry" under "mcp" by hand.`)
      .waitFor();
    assert.equal(fs.readFileSync(configPath, 'utf8'), commented);
  });
});

function findServerList(devaim: DevaimSession): Locator {
  return devaim.page.getByRole('region', { name: 'MCP servers' });
}

function findServerCard(devaim: DevaimSession, name: string): Locator {
  return findServerList(devaim)
    .getByRole('article')
    .filter({ has: devaim.page.getByRole('heading', { name, exact: true }) });
}

function findRecommended(devaim: DevaimSession, name: string): Locator {
  return devaim.page.getByRole('listitem').filter({ hasText: name });
}

describe('Settings → Connectors', () => {
  it('adds a recommended connector, which then shows as added, with its server in the list', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Connectors');
    const playwright = findRecommended(devaim, 'Browser (Playwright)');

    await playwright.getByRole('button', { name: 'Add', exact: true }).click();

    await playwright.getByText('Added', { exact: true }).waitFor();
    await findServerCard(devaim, 'playwright').getByText('npx @playwright/mcp@0.0.87', { exact: true }).waitFor();
    assert.deepEqual(
      {
        chrome: await findRecommended(devaim, 'Chrome (DevTools)').getByRole('button').allTextContents(),
        playwright: await playwright.getByRole('button').count(),
      },
      { chrome: ['Add'], playwright: 0 },
    );
  });

  it('lists a server added while the servers are read for the first time', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    // The answer of the first read, from before the server is added.
    await answerMainProcessCalls(devaim.app, 'listMcpServers', [{ value: [] }]);
    const releaseFirstRead = await holdMainProcessCalls(devaim.app, 'listMcpServers');
    await openSettingsSection(devaim, 'Connectors');
    const countAdds = await countMainProcessCalls(devaim.app, 'addMcpServer');

    await devaim.page.getByLabel('Name', { exact: true }).fill('docs');
    await devaim.page.getByLabel('URL or command').fill('https://docs.example/mcp');
    await devaim.page.getByRole('button', { name: 'Add the server' }).click();
    await waitUntil(async () => (await countAdds()) > 0);
    await releaseFirstRead();
    await devaim.page.getByRole('status').getByText('Added docs.').waitFor();

    assert.equal(await devaim.page.getByRole('article').getByRole('heading', { name: 'docs' }).isVisible(), true);
  });

  it('says why a recommended connector could not be added', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Connectors');
    await answerMainProcessCalls(devaim.app, 'addRecommendedConnector', [{ error: 'The OpenCode config is read-only.' }]);

    await findRecommended(devaim, 'Browser (Playwright)').getByRole('button', { name: 'Add', exact: true }).click();

    await devaim.page.getByRole('alert').getByText('The OpenCode config is read-only.', { exact: true }).waitFor();
  });

  it('logs in to a remote server in a terminal, then reads the servers and the recommended connectors again', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    writeGlobalOpencodeConfig(devaim.rootPath, { mcp: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } } });
    await openSettingsSection(devaim, 'Connectors');
    const logIn = findServerCard(devaim, 'sentry').getByRole('button', { name: 'Log in', exact: true });
    await logIn.waitFor();
    const countServerReads = await countMainProcessCalls(devaim.app, 'listMcpServers');
    const countRecommendedReads = await countMainProcessCalls(devaim.app, 'listRecommendedConnectors');

    await logIn.click();

    const terminal = devaim.page.getByRole('region', { name: 'Terminal', exact: true });
    await terminal.getByText('Log in to sentry.', { exact: true }).waitFor();
    await terminal.getByRole('status').filter({ hasText: 'The process ended with code 0.' }).waitFor({ state: 'attached' });
    await waitUntil(async () => (await countServerReads()) === 1 && (await countRecommendedReads()) === 1);
    assert.equal(await terminal.getByRole('textbox').evaluate((input) => input === document.activeElement), true);
  });

  it('says why a server could not be added and keeps the focus on Add the server, then adds it and empties the form', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Connectors');
    const name = devaim.page.getByLabel('Name', { exact: true });
    const target = devaim.page.getByLabel('URL or command');
    const addServer = devaim.page.getByRole('button', { name: 'Add the server' });
    await answerMainProcessCalls(devaim.app, 'addMcpServer', [{ error: 'The disk is full.' }]);
    await name.fill('docs');
    await target.fill('https://docs.example/mcp');

    await addServer.click();

    const failure = devaim.page.getByRole('alert').filter({ hasText: 'The disk is full.' });
    await failure.waitFor();
    assert.deepEqual(
      { name: await name.inputValue(), target: await target.inputValue(), isAddFocused: await waitForFocus(addServer) },
      { name: 'docs', target: 'https://docs.example/mcp', isAddFocused: true },
    );

    await addServer.click();

    await devaim.page.getByRole('status').getByText('Added docs.', { exact: true }).waitFor();
    await findServerCard(devaim, 'docs').waitFor();
    assert.deepEqual(
      { name: await name.inputValue(), target: await target.inputValue(), failures: await failure.count() },
      { name: '', target: '', failures: 0 },
    );
  });

  it('shows why the servers or the recommended connectors could not be read in their place, then both once they are read on the next show', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    writeGlobalOpencodeConfig(devaim.rootPath, { mcp: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } } });
    await answerMainProcessCalls(devaim.app, 'listMcpServers', [{ error: 'OpenCode did not answer.' }]);
    await answerMainProcessCalls(devaim.app, 'listRecommendedConnectors', [{ error: 'The recommended connectors are unknown.' }]);

    await openSettingsSection(devaim, 'Connectors');

    const serverList = findServerList(devaim);
    await serverList.getByRole('alert').getByText('OpenCode did not answer.', { exact: true }).waitFor();
    await devaim.page.getByRole('alert').getByText('The recommended connectors are unknown.', { exact: true }).waitFor();
    assert.deepEqual(
      { cards: await serverList.getByRole('article').count(), recommended: await findRecommended(devaim, 'Browser (Playwright)').count() },
      { cards: 0, recommended: 0 },
    );

    await showSettingsSection(devaim, 'Appearance');
    await showSettingsSection(devaim, 'Connectors');

    await findServerCard(devaim, 'sentry').waitFor();
    await findRecommended(devaim, 'Browser (Playwright)').waitFor();
    assert.equal(
      await devaim.page
        .getByRole('alert')
        .filter({ hasText: /did not answer|are unknown/ })
        .count(),
      0,
    );
  });

  it('turns the buttons of the other servers off while an Edit form is open, and closes it on Escape, the focus back on Edit', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    writeGlobalOpencodeConfig(devaim.rootPath, {
      mcp: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' }, last: { type: 'local', command: ['npx', '-y', 'last-mcp'] } },
    });
    await openSettingsSection(devaim, 'Connectors');
    const editSentry = findServerList(devaim).getByRole('button', { name: 'Edit sentry', exact: true });
    const lastButtons = findServerCard(devaim, 'last').getByRole('button');

    await editSentry.click();

    const editForm = findServerList(devaim).getByRole('form', { name: 'Edit sentry' });
    await editForm.waitFor();
    assert.deepEqual(
      await lastButtons.evaluateAll((buttons) => buttons.map((button) => [button.textContent, (button as HTMLButtonElement).disabled])),
      [
        ['Edit', true],
        ['Delete', true],
      ],
    );

    await editForm.getByLabel('URL or command').press('Escape');

    await editForm.waitFor({ state: 'detached' });
    assert.equal(await waitForFocus(editSentry), true);
    assert.deepEqual(
      await lastButtons.evaluateAll((buttons) => buttons.map((button) => [button.textContent, (button as HTMLButtonElement).disabled])),
      [
        ['Edit', false],
        ['Delete', false],
      ],
    );
  });

  it('gives the focus to the first button of the server that takes the place of the one deleted', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    writeGlobalOpencodeConfig(devaim.rootPath, {
      mcp: {
        first: { type: 'remote', url: 'https://first.example/mcp' },
        sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' },
        last: { type: 'local', command: ['npx', '-y', 'last-mcp'] },
      },
    });
    await openSettingsSection(devaim, 'Connectors');
    await answerNextConfirmation(devaim.app, true);

    await findServerList(devaim).getByRole('button', { name: 'Delete sentry', exact: true }).click();

    await findServerCard(devaim, 'sentry').waitFor({ state: 'detached' });
    assert.equal(await waitForFocus(findServerList(devaim).getByRole('button', { name: 'Edit last', exact: true })), true);
  });
});

describe('Settings → Connectors, with the changes the user approved', () => {
  it('keeps the servers and the recommended connectors while it reads them again on a show, marked busy', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    writeGlobalOpencodeConfig(devaim.rootPath, { mcp: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } } });
    await openSettingsSection(devaim, 'Connectors');
    await findServerCard(devaim, 'sentry').waitFor();
    const releaseServers = await holdMainProcessCalls(devaim.app, 'listMcpServers');
    const releaseRecommended = await holdMainProcessCalls(devaim.app, 'listRecommendedConnectors');

    await showSettingsSection(devaim, 'Appearance');
    await showSettingsSection(devaim, 'Connectors');

    const serverList = findServerList(devaim);
    await serverList.and(devaim.page.locator('[aria-busy="true"]')).waitFor();
    const whileReading = {
      hasCard: await findServerCard(devaim, 'sentry').isVisible(),
      hasRecommended: await findRecommended(devaim, 'Browser (Playwright)').isVisible(),
      loading: await devaim.page.getByText('Loading the MCP servers…').count(),
    };
    await releaseServers();
    await releaseRecommended();
    await serverList.and(devaim.page.locator('[aria-busy="true"]')).waitFor({ state: 'detached' });

    assert.deepEqual(whileReading, { hasCard: true, hasRecommended: true, loading: 0 });
  });

  it('keeps the focus on Add the server and on Save while they send, marked unavailable', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    writeGlobalOpencodeConfig(devaim.rootPath, { mcp: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } } });
    await openSettingsSection(devaim, 'Connectors');
    await findServerCard(devaim, 'sentry').waitFor();
    const releaseAdd = await holdMainProcessCalls(devaim.app, 'addMcpServer');
    await devaim.page.getByLabel('Name', { exact: true }).fill('docs');
    await devaim.page.getByLabel('URL or command').fill('https://docs.example/mcp');
    const addServer = devaim.page.getByRole('button', { name: 'Add the server' });

    await addServer.click();

    const adding = { isFocused: await waitForFocus(addServer), isUnavailable: await addServer.getAttribute('aria-disabled') };
    await releaseAdd();
    await devaim.page.getByRole('status').getByText('Added docs.', { exact: true }).waitFor();
    const releaseSave = await holdMainProcessCalls(devaim.app, 'updateMcpServer');
    await findServerList(devaim).getByRole('button', { name: 'Edit sentry', exact: true }).click();
    const save = findServerList(devaim).getByRole('button', { name: 'Save', exact: true });
    await save.click();
    const saving = { isFocused: await waitForFocus(save), isUnavailable: await save.getAttribute('aria-disabled') };
    await releaseSave();
    await findServerList(devaim).getByRole('form').waitFor({ state: 'detached' });

    assert.deepEqual(
      { adding, saving },
      { adding: { isFocused: true, isUnavailable: 'true' }, saving: { isFocused: true, isUnavailable: 'true' } },
    );
  });

  it('keeps the recommended connectors while one is added, its Add focused, and says above them why an add failed', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Connectors');
    const playwright = findRecommended(devaim, 'Browser (Playwright)');
    const chrome = findRecommended(devaim, 'Chrome (DevTools)');
    const addPlaywright = playwright.getByRole('button', { name: 'Add', exact: true });
    await addPlaywright.waitFor();
    const releaseAdd = await holdMainProcessCalls(devaim.app, 'addRecommendedConnector');

    await addPlaywright.click();

    const adding = {
      isFocused: await waitForFocus(addPlaywright),
      isUnavailable: await addPlaywright.getAttribute('aria-disabled'),
      isChromeWaiting: await chrome.getByRole('button', { name: 'Add', exact: true }).isDisabled(),
    };
    await releaseAdd();
    await playwright.getByText('Added', { exact: true }).waitFor();
    await answerMainProcessCalls(devaim.app, 'addRecommendedConnector', [{ error: 'The OpenCode config is read-only.' }]);
    await chrome.getByRole('button', { name: 'Add', exact: true }).click();
    await devaim.page.getByRole('alert').getByText('The OpenCode config is read-only.', { exact: true }).waitFor();

    assert.deepEqual(
      { adding, isChromeShown: await chrome.getByRole('button', { name: 'Add', exact: true }).isVisible() },
      { adding: { isFocused: true, isUnavailable: 'true', isChromeWaiting: true }, isChromeShown: true },
    );
  });

  it('keeps what the last deletion did, then an open Edit form and what it holds, when Connectors shows again', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    writeGlobalOpencodeConfig(devaim.rootPath, {
      mcp: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' }, last: { type: 'local', command: ['npx', '-y', 'last-mcp'] } },
    });
    await openSettingsSection(devaim, 'Connectors');
    const isRead = () => findServerList(devaim).and(devaim.page.locator('[aria-busy="true"]')).waitFor({ state: 'detached' });
    await answerNextConfirmation(devaim.app, true);
    await findServerList(devaim).getByRole('button', { name: 'Delete last', exact: true }).click();
    const deleted = devaim.page
      .getByRole('status')
      .getByText('Deleted last. Running agents keep their current connectors. The change applies the next time an agent or review starts.');
    await deleted.waitFor();

    await showSettingsSection(devaim, 'Appearance');
    await showSettingsSection(devaim, 'Connectors');
    await isRead();
    const isDeletedSaid = await deleted.isVisible();
    await findServerList(devaim).getByRole('button', { name: 'Edit sentry', exact: true }).click();
    const editForm = findServerList(devaim).getByRole('form', { name: 'Edit sentry' });
    await editForm.getByLabel('URL or command').fill('https://sentry.acme.dev/mcp');
    await showSettingsSection(devaim, 'Appearance');
    await showSettingsSection(devaim, 'Connectors');
    await isRead();

    assert.deepEqual(
      { isDeletedSaid, target: await editForm.getByLabel('URL or command').inputValue() },
      { isDeletedSaid: true, target: 'https://sentry.acme.dev/mcp' },
    );
  });

  it('says above the servers why a save failed once its form is closed', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    writeGlobalOpencodeConfig(devaim.rootPath, { mcp: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } } });
    await openSettingsSection(devaim, 'Connectors');
    await answerMainProcessCalls(devaim.app, 'updateMcpServer', [{ error: 'The disk is full.' }]);
    const releaseSave = await holdMainProcessCalls(devaim.app, 'updateMcpServer');
    await findServerList(devaim).getByRole('button', { name: 'Edit sentry', exact: true }).click();
    const editForm = findServerList(devaim).getByRole('form', { name: 'Edit sentry' });
    await editForm.getByLabel('URL or command').fill('https://sentry.acme.dev/mcp');
    await editForm.getByRole('button', { name: 'Save', exact: true }).click();

    await editForm.getByLabel('URL or command').press('Escape');
    await editForm.waitFor({ state: 'detached' });
    await releaseSave();

    await devaim.page.getByRole('alert').getByText('The disk is full.', { exact: true }).waitFor();
  });

  it('closes the Edit form when the read after a failed save fails too, and says why the save failed above the servers', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    writeGlobalOpencodeConfig(devaim.rootPath, { mcp: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } } });
    await openSettingsSection(devaim, 'Connectors');
    await findServerList(devaim).getByRole('button', { name: 'Edit sentry', exact: true }).click();
    await answerMainProcessCalls(devaim.app, 'updateMcpServer', [{ error: 'The disk is full.' }]);
    await answerMainProcessCalls(devaim.app, 'listMcpServers', [{ error: 'OpenCode did not answer.' }]);

    await findServerList(devaim).getByRole('button', { name: 'Save', exact: true }).click();

    await findServerList(devaim).getByRole('alert').getByText('OpenCode did not answer.', { exact: true }).waitFor();
    await devaim.page.getByRole('alert').getByText('The disk is full.', { exact: true }).waitFor();
    await showSettingsSection(devaim, 'Appearance');
    await showSettingsSection(devaim, 'Connectors');
    await findServerCard(devaim, 'sentry').waitFor();
    assert.equal(await findServerList(devaim).getByRole('form').count(), 0);
  });
});
