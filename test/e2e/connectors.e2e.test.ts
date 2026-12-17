import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { answerNextConfirmation, launchDevaim, listShownConfirmations } from './support/launch-devaim.ts';
import { openSettingsSection } from './support/settings-steps.ts';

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
