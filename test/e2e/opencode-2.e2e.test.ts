import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { READY_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from '#main/integrations/opencode-server.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { launchDevaim } from './support/launch-devaim.ts';
import {
  chooseProjectType,
  confirmNewProject,
  createProjectFromAssignedIssue,
  findSidebarProject,
  openNewProjectModels,
  openProjectModels,
  startNewProject,
} from './support/project-steps.ts';
import { isProcessAlive } from './support/process-tree.ts';
import { findReview, findReviewButton, findReviewViewer } from './support/review-steps.ts';
import { listRunProcesses } from './support/run-processes.ts';
import { openSettingsSection } from './support/settings-steps.ts';
import { waitUntil } from './support/wait-until.ts';

const DATABASE_SET_UP_WAIT_MS = READY_TIMEOUT_MS;
const MARGIN_MS = 10_000;
const FAKE_SERVER_FILE = 'fake-opencode-server.mjs';
const MCP_SERVER_LIST_TIMEOUT_MS = DATABASE_SET_UP_WAIT_MS + READY_TIMEOUT_MS + REQUEST_TIMEOUT_MS + MARGIN_MS;
const CLAUDE_AGENT_SIGN_IN = {
  id: 'claude-agent',
  name: 'Claude Agent',
  connections: [{ type: 'credential', id: 'cred_claude', label: 'Claude Agent', method: 'external' }],
};

describe('OpenCode 2', () => {
  it('moves the Claude models of Vertex AI from their OpenCode 1 provider at start', async () => {
    const project = generateProject({ model: 'google-vertex-anthropic/claude-opus-5-5@default', variant: 'high' });

    const devaim = await launchDevaim({ userDataFiles: { 'projects.json': [project] } });
    after(() => devaim.close());

    const { model, variant } = devaim.fetchProjectByTitle(project.issue.title);
    assert.deepEqual({ model, variant }, { model: 'google-vertex/claude-opus-5-5@default', variant: 'high' });
  });

  it('ends the helper server of OpenCode when devaim quits, even one that does not end by itself', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_FAKE_OPENCODE_IGNORES_CLOSE: '1' } });
    after(() => devaim.close());
    const listHelperServers = () =>
      listRunProcesses(devaim.rootPath).filter(({ programPaths }) => programPaths.some((program) => program.endsWith(FAKE_SERVER_FILE)));
    await waitUntil(() => listHelperServers().length > 0);
    const helperServers = listHelperServers();

    const { hasQuitInTime } = await devaim.restart();

    assert.deepEqual(
      {
        serverCount: helperServers.length,
        hasQuitInTime,
        survivingServers: helperServers.filter(({ processId }) => isProcessAlive(processId)),
      },
      { serverCount: 1, hasQuitInTime: true, survivingServers: [] },
    );
  });

  it('gives the resumed agent session the model that the project switched to', async () => {
    const sessionsPath = path.join(createTemporaryDirectory(), 'opencode-sessions.json');
    const recordPath = path.join(createTemporaryDirectory(), 'opencode-calls.jsonl');
    fs.writeFileSync(sessionsPath, '[]');
    const devaim = await launchDevaim({
      settings: { defaultModel: 'anthropic/claude-opus-5-5', defaultVariant: 'high' },
      environment: { DEVAIM_FAKE_OPENCODE_SESSIONS: sessionsPath, DEVAIM_FAKE_OPENCODE_RECORD: recordPath },
    });
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, {
      issueTitle: 'Bulk archive of board cards',
      typeLabel: 'domain.projectTypes.feature.label',
    });
    await devaim.page.getByRole('tabpanel', { name: 'Agent' }).getByText('Looking at the code paths that send the invitations…').waitFor();
    const initialSessionId = devaim.fetchProjectByTitle('Bulk archive of board cards').agentSessionId;
    assert.ok(initialSessionId);
    await devaim.restart();
    await findSidebarProject(devaim, 'Bulk archive of board cards').click();
    await devaim.page.getByRole('tabpanel', { name: 'Agent' }).getByText('Looking at the code paths that send the invitations…').waitFor();
    const workspace = devaim.page.getByRole('region', { name: 'Bulk archive of board cards' });
    await (await openProjectModels(workspace)).selectOption('openai/gpt-5');
    await workspace.getByRole('combobox', { name: 'Effort' }).selectOption('high');
    // In a small window, the panel is over the banner.
    await devaim.page.keyboard.press('Escape');

    await devaim.page.getByRole('button', { name: 'Restart agent' }).click();

    await waitUntil(() => readSessionModel(sessionsPath, initialSessionId)?.providerID === 'openai');
    assert.deepEqual(
      {
        sessionModel: readSessionModel(sessionsPath, initialSessionId),
        switchCount: countModelSwitches(recordPath, initialSessionId),
      },
      { sessionModel: { providerID: 'openai', id: 'gpt-5', variant: 'high' }, switchCount: 2 },
    );
  });

  it('starts a new project agent and a review on the chosen model even when free models appear first, without prompting another model', async () => {
    const directory = createTemporaryDirectory();
    const sessionsPath = path.join(directory, 'opencode-sessions.json');
    const accountsPath = path.join(directory, 'opencode-accounts.json');
    const recordPath = path.join(directory, 'opencode-calls.jsonl');
    fs.writeFileSync(sessionsPath, '[]');
    fs.writeFileSync(accountsPath, JSON.stringify([CLAUDE_AGENT_SIGN_IN]));
    const devaim = await launchDevaim({
      claudeCode: 'signed-in',
      settings: { defaultModel: 'claude-agent/opus', defaultVariant: 'high', areFreeModelsEnabled: false },
      environment: {
        DEVAIM_FAKE_OPENCODE_ACCOUNTS: accountsPath,
        DEVAIM_FAKE_OPENCODE_FREE_MODELS: '1',
        DEVAIM_FAKE_OPENCODE_SESSIONS: sessionsPath,
        DEVAIM_FAKE_OPENCODE_RECORD: recordPath,
        DEVAIM_FAKE_OPENCODE_DESCRIBE_LAUNCH: '1',
      },
    });
    after(() => devaim.close());

    const modelSelect = await openNewProjectModels(devaim, 'Bulk archive of board cards');
    await modelSelect.locator('option[value="claude-agent/opus"]').waitFor({ state: 'attached' });
    await chooseProjectType(devaim, { workTitle: 'Bulk archive of board cards', typeLabel: 'domain.projectTypes.feature.label' });
    await confirmNewProject(devaim);

    const agent = devaim.page.getByRole('tabpanel', { name: 'Agent' });
    await agent.getByText('Model: claude-agent/opus#high', { exact: true }).waitFor();
    await agent.getByText('Looking at the code paths that send the invitations…').waitFor();
    const agentSessionId = devaim.fetchProjectByTitle('Bulk archive of board cards').agentSessionId;
    assert.ok(agentSessionId);

    await devaim.page.getByRole('tab', { name: 'Review', exact: true }).click();
    await findReviewButton(findReview(devaim, 'Functional review'), 'Run').click();
    const reviewTerminal = findReviewViewer(devaim);
    await reviewTerminal.getByText('Model: claude-agent/opus#high', { exact: true }).waitFor();
    await reviewTerminal.getByText('Looking at the code paths that send the invitations…').waitFor();

    const sessions = readSessions(sessionsPath);
    const promptedModels = readPromptedModels(recordPath);
    assert.deepEqual(
      {
        agentSessionIdAfterReview: devaim.fetchProjectByTitle('Bulk archive of board cards').agentSessionId,
        sessionModels: sessions.map((session) => session.model),
        promptedModels,
      },
      {
        agentSessionIdAfterReview: agentSessionId,
        sessionModels: [
          { providerID: 'claude-agent', id: 'opus', variant: 'high' },
          { providerID: 'claude-agent', id: 'opus', variant: 'high' },
        ],
        promptedModels: ['claude-agent/opus#high', 'claude-agent/opus#high'],
      },
    );
  });

  it('shows a readable error and sends no prompt when the saved model is missing from the settled list, even when free models appear first', async () => {
    const directory = createTemporaryDirectory();
    const sessionsPath = path.join(directory, 'opencode-sessions.json');
    const accountsPath = path.join(directory, 'opencode-accounts.json');
    const recordPath = path.join(directory, 'opencode-calls.jsonl');
    fs.writeFileSync(sessionsPath, '[]');
    fs.writeFileSync(accountsPath, '[]');
    const project = generateProject({ model: 'claude-agent/opus', variant: 'high', worktreePath: createTemporaryDirectory() });
    const devaim = await launchDevaim({
      settings: { areFreeModelsEnabled: false },
      userDataFiles: { 'projects.json': [project] },
      environment: {
        DEVAIM_FAKE_OPENCODE_ACCOUNTS: accountsPath,
        DEVAIM_FAKE_OPENCODE_FREE_MODELS: '1',
        DEVAIM_FAKE_OPENCODE_SESSIONS: sessionsPath,
        DEVAIM_FAKE_OPENCODE_RECORD: recordPath,
      },
    });
    after(() => devaim.close());

    await findSidebarProject(devaim, project.issue.title).click();

    const workspace = devaim.page.getByRole('region', { name: project.issue.title });
    await workspace
      .getByRole('tabpanel', { name: 'Agent' })
      .getByRole('status')
      .getByText('Could not start: claude-agent/opus is not available. Pick another model.')
      .waitFor();
    assert.deepEqual(
      {
        savedSessionId: devaim.fetchProjectByTitle(project.issue.title).agentSessionId,
        sessions: readSessions(sessionsPath),
        promptedModels: readPromptedModels(recordPath),
      },
      { savedSessionId: null, sessions: [], promptedModels: [] },
    );
  });

  it('shows Default in the open project once devaim cleared an effort that its model no longer offers', async () => {
    const project = generateProject({ model: 'openai/gpt-5', variant: 'max' });
    const devaim = await launchDevaim({ userDataFiles: { 'projects.json': [project] } });
    after(() => devaim.close());

    await findSidebarProject(devaim, project.issue.title).click();

    const workspace = devaim.page.getByRole('region', { name: project.issue.title });
    await openProjectModels(workspace);
    const effortSelect = workspace.getByRole('combobox', { name: 'Effort' });
    await devaim.page.waitForFunction((select) => (select as HTMLSelectElement | null)?.value === '', await effortSelect.elementHandle());
    assert.equal(devaim.fetchProjectByTitle(project.issue.title).variant, null);
  });

  it('reads an MCP server of an OpenCode 1 config with the OpenCode 2 that the app bundles', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_OPENCODE_BIN: '' } });
    after(() => devaim.close());
    const configDirectory = path.join(devaim.rootPath, 'home', '.config', 'opencode');
    fs.mkdirSync(configDirectory, { recursive: true });
    const opencode1Config = { mcp: { 'demo-docs': { type: 'remote', url: 'https://docs.example.invalid/mcp', enabled: false } } };
    fs.writeFileSync(path.join(configDirectory, 'opencode.json'), JSON.stringify(opencode1Config));

    await openSettingsSection(devaim, 'Connectors');

    const serverList = devaim.page.getByRole('region', { name: 'MCP servers' });
    await serverList.and(devaim.page.locator('[aria-busy="true"]')).waitFor({ state: 'detached', timeout: MCP_SERVER_LIST_TIMEOUT_MS });
    const serverCard = serverList.getByRole('article').filter({ has: devaim.page.getByRole('heading', { name: 'demo-docs' }) });
    assert.deepEqual(
      {
        errors: await serverList.getByRole('alert').allTextContents(),
        hasTarget: await serverCard.getByText('https://docs.example.invalid/mcp', { exact: true }).isVisible(),
        isOff: await serverCard.getByText('Off', { exact: true }).isVisible(),
        hasEdit: await serverCard.getByRole('button', { name: 'Edit demo-docs', exact: true }).isVisible(),
        hasDelete: await serverCard.getByRole('button', { name: 'Delete demo-docs', exact: true }).isVisible(),
      },
      { errors: [], hasTarget: true, isOff: true, hasEdit: true, hasDelete: true },
    );
  });

  it('adds a local MCP server to the global OpenCode config from Settings → Connectors', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Connectors');

    await devaim.page.getByLabel('Name', { exact: true }).fill('everything');
    await devaim.page.getByLabel('URL or command').fill('npx -y @modelcontextprotocol/server-everything');
    await devaim.page.getByRole('button', { name: 'Add the server' }).click();

    const serverCard = devaim.page.getByRole('article').filter({ has: devaim.page.getByRole('heading', { name: 'everything' }) });
    await serverCard.getByText('npx @modelcontextprotocol/server-everything').waitFor();
    await devaim.page.getByRole('status').getByText('Added everything.').waitFor();
    const config = JSON.parse(fs.readFileSync(path.join(devaim.rootPath, 'home', '.config', 'opencode', 'opencode.json'), 'utf8'));
    assert.deepEqual(config.mcp, { everything: { type: 'local', command: ['npx', '-y', '@modelcontextprotocol/server-everything'] } });
  });

  it('adds an MCP server to the OpenCode config under XDG_CONFIG_HOME, where OpenCode reads it', async () => {
    const configHome = createTemporaryDirectory();
    const devaim = await launchDevaim({ environment: { XDG_CONFIG_HOME: configHome } });
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Connectors');

    await devaim.page.getByLabel('Name', { exact: true }).fill('everything');
    await devaim.page.getByLabel('URL or command').fill('npx -y @modelcontextprotocol/server-everything');
    await devaim.page.getByRole('button', { name: 'Add the server' }).click();

    const serverCard = devaim.page.getByRole('article').filter({ has: devaim.page.getByRole('heading', { name: 'everything' }) });
    await serverCard.getByText('npx @modelcontextprotocol/server-everything').waitFor();
    assert.deepEqual(
      {
        isInXdgConfigHome: fs.existsSync(path.join(configHome, 'opencode', 'opencode.json')),
        isInHome: fs.existsSync(path.join(devaim.rootPath, 'home', '.config', 'opencode', 'opencode.json')),
      },
      { isInXdgConfigHome: true, isInHome: false },
    );
  });

  it('marks and focuses the field of the MCP form that devaim cannot read', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Connectors');
    const nameInput = devaim.page.getByLabel('Name', { exact: true });
    const targetInput = devaim.page.getByLabel('URL or command');
    await nameInput.fill('sentry');
    await targetInput.fill('mcp.sentry.dev/mcp');

    await devaim.page.getByRole('button', { name: 'Add the server' }).click();

    const problem = devaim.page.getByRole('alert').getByText('mcp.sentry.dev/mcp looks like a web address.', { exact: false });
    await problem.waitFor();
    assert.deepEqual(
      {
        isNameInvalid: (await nameInput.getAttribute('aria-invalid')) === 'true',
        target: await targetInput.getAttribute('aria-invalid'),
        targetDescription: await targetInput.evaluate((input) =>
          (input.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent),
        ),
        isTargetFocused: await targetInput.evaluate((input) => input === document.activeElement),
      },
      {
        isNameInvalid: false,
        target: 'true',
        targetDescription: [
          'The https:// URL of a remote server, or the command that starts a local server, such as npx -y @playwright/mcp. Put quotes around an argument that has spaces.',
          await problem.textContent(),
        ],
        isTargetFocused: true,
      },
    );
  });
});

interface RecordedSession {
  id: string;
  model?: { providerID: string; id: string; variant?: string };
}

function readSessions(sessionsPath: string): RecordedSession[] {
  return fs.existsSync(sessionsPath) ? (JSON.parse(fs.readFileSync(sessionsPath, 'utf8')) as RecordedSession[]) : [];
}

function readSessionModel(sessionsPath: string, sessionId: string) {
  return readSessions(sessionsPath).find((session) => session.id === sessionId)?.model;
}

function countModelSwitches(recordPath: string, sessionId: string): number {
  const route = `/api/session/${encodeURIComponent(sessionId)}/model`;
  return readRecordEntries(recordPath).filter(([method, pathName]) => method === 'POST' && pathName === route).length;
}

function readPromptedModels(recordPath: string): string[] {
  return readRecordEntries(recordPath)
    .filter(([kind]) => kind === 'PROMPT')
    .map(([, model]) => model ?? '');
}

function readRecordEntries(recordPath: string): string[][] {
  if (!fs.existsSync(recordPath)) return [];
  return fs
    .readFileSync(recordPath, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string[]);
}
