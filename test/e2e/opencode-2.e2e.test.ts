import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { READY_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from '#main/integrations/opencode-server.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from './support/project-steps.ts';
import { openSettingsSection } from './support/settings-steps.ts';

const DATABASE_SET_UP_WAIT_MS = READY_TIMEOUT_MS;
const MARGIN_MS = 10_000;
const MCP_SERVER_LIST_TIMEOUT_MS = DATABASE_SET_UP_WAIT_MS + READY_TIMEOUT_MS + REQUEST_TIMEOUT_MS + MARGIN_MS;

describe('OpenCode 2', () => {
  it('moves the Claude models of Vertex AI from their OpenCode 1 provider at start', async () => {
    const project = generateProject({ model: 'google-vertex-anthropic/claude-opus-5-5@default', variant: 'high' });

    const devaim = await launchDevaim({ userDataFiles: { 'projects.json': [project] } });
    after(() => devaim.close());

    const { model, variant } = devaim.fetchProjectByTitle(project.issue.title);
    assert.deepEqual({ model, variant }, { model: 'google-vertex/claude-opus-5-5@default', variant: 'high' });
  });

  it('gives the resumed agent session the model that the project switched to', async () => {
    const sessionsPath = path.join(createTemporaryDirectory(), 'opencode-sessions.json');
    const recordPath = path.join(createTemporaryDirectory(), 'opencode-calls.jsonl');
    fs.writeFileSync(
      sessionsPath,
      JSON.stringify([
        { id: 'ses_main', title: 'Bulk unlock', model: { providerID: 'anthropic', id: 'claude-opus-5-5', variant: 'high' } },
      ]),
    );
    const devaim = await launchDevaim({
      settings: { defaultModel: 'anthropic/claude-opus-5-5', defaultVariant: 'high' },
      environment: { DEVAIM_FAKE_OPENCODE_SESSIONS: sessionsPath, DEVAIM_FAKE_OPENCODE_RECORD: recordPath },
    });
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, {
      issueTitle: 'Bulk unlock of path steps',
      typeLabel: 'domain.projectTypes.feature.label',
    });
    recordAgentSession(devaim, 'Bulk unlock of path steps', 'ses_main');
    await devaim.restart();
    await findSidebarProject(devaim, 'Bulk unlock of path steps').click();
    await devaim.page.locator('.agent-tab .xterm').getByText('Looking at the code paths that send the invitations…').waitFor();
    const header = devaim.page.locator('.project-workspace:visible .workspace-header');
    await header.getByRole('combobox', { name: 'Model' }).selectOption('openai/gpt-5');
    await header.getByRole('combobox', { name: 'Effort' }).selectOption('high');

    await devaim.page.getByRole('button', { name: 'Restart agent' }).click();

    await waitUntil(() => readFirstSessionModel(sessionsPath)?.providerID === 'openai');
    assert.deepEqual(
      { sessionModel: readFirstSessionModel(sessionsPath), switchCount: countModelSwitches(recordPath) },
      { sessionModel: { providerID: 'openai', id: 'gpt-5', variant: 'high' }, switchCount: 1 },
    );
  });

  it('shows Default in the open project once devaim cleared an effort that its model no longer offers', async () => {
    const project = generateProject({ model: 'openai/gpt-5', variant: 'max' });
    const devaim = await launchDevaim({ userDataFiles: { 'projects.json': [project] } });
    after(() => devaim.close());

    await findSidebarProject(devaim, project.issue.title).click();

    const effortSelect = devaim.page.locator('.project-workspace:visible .workspace-header').getByRole('combobox', { name: 'Effort' });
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

    await devaim.page.locator('.connector-table[aria-busy="true"]').waitFor({ state: 'detached', timeout: MCP_SERVER_LIST_TIMEOUT_MS });
    const serverList = devaim.page.locator('.connector-table');
    const serverCard = serverList.locator('article', { has: devaim.page.getByRole('heading', { name: 'demo-docs' }) });
    assert.deepEqual(
      {
        errors: await serverList.getByRole('alert').allTextContents(),
        targets: await serverCard.locator('.connector-target').allTextContents(),
        isOff: await serverCard.getByText('Off', { exact: true }).isVisible(),
        hasEdit: await serverCard.getByRole('button', { name: 'Edit demo-docs', exact: true }).isVisible(),
        hasDelete: await serverCard.getByRole('button', { name: 'Delete demo-docs', exact: true }).isVisible(),
      },
      { errors: [], targets: ['https://docs.example.invalid/mcp'], isOff: true, hasEdit: true, hasDelete: true },
    );
  });

  it('adds a local MCP server to the global OpenCode config from Settings → Connectors', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Connectors');

    await devaim.page.getByLabel('Name', { exact: true }).fill('everything');
    await devaim.page.getByLabel('URL or command').fill('npx -y @modelcontextprotocol/server-everything');
    await devaim.page.getByRole('button', { name: 'Add the server' }).click();

    const serverCard = devaim.page.locator('article', { has: devaim.page.getByRole('heading', { name: 'everything' }) });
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

    const serverCard = devaim.page.locator('article', { has: devaim.page.getByRole('heading', { name: 'everything' }) });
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

    await devaim.page.getByRole('alert').getByText('mcp.sentry.dev/mcp looks like a web address.', { exact: false }).waitFor();
    assert.deepEqual(
      {
        name: await nameInput.getAttribute('aria-invalid'),
        target: await targetInput.getAttribute('aria-invalid'),
        targetDescription: await targetInput.getAttribute('aria-describedby'),
        isTargetFocused: await targetInput.evaluate((input) => input === document.activeElement),
      },
      { name: 'false', target: 'true', targetDescription: 'mcp-server-target-hint mcp-server-error', isTargetFocused: true },
    );
  });
});

function readFirstSessionModel(sessionsPath: string): { providerID: string } | undefined {
  return (JSON.parse(fs.readFileSync(sessionsPath, 'utf8')) as Array<{ model?: { providerID: string } }>)[0]?.model;
}

async function waitUntil(isDone: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!isDone() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
}

function recordAgentSession(devaim: DevaimSession, issueTitle: string, agentSessionId: string): void {
  const projectsPath = path.join(devaim.rootPath, 'user-data', 'projects.json');
  const projects = JSON.parse(fs.readFileSync(projectsPath, 'utf8')) as Array<{ issue: { title: string } }>;
  fs.writeFileSync(
    projectsPath,
    JSON.stringify(projects.map((project) => (project.issue.title === issueTitle ? { ...project, agentSessionId } : project))),
  );
}

function countModelSwitches(recordPath: string): number {
  return fs
    .readFileSync(recordPath, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('["POST"')).length;
}
