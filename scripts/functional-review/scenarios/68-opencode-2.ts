import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from 'playwright';
import { type DevaimSession, answerNextConfirmation } from '#e2e-support/launch-devaim.ts';
import {
  chooseProjectType,
  confirmNewProject,
  findSidebarProject,
  openNewProjectModels,
  openProjectModels,
} from '#e2e-support/project-steps.ts';
import { openSettingsSection } from '#e2e-support/settings-steps.ts';
import type { Project } from '#shared/contract';
import { createUnmanagedTemporaryDirectory } from '#test-support/temporary.ts';
import type { ReviewScenario } from '../review-kit.ts';

const ARGUMENTS_DOUBLE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'doubles', 'opencode-2-arguments');
const FAKE_DIRECTORY = createUnmanagedTemporaryDirectory('devaim-review-68-');
const ACCOUNTS_PATH = path.join(FAKE_DIRECTORY, 'opencode-accounts.json');
const CALLS_PATH = path.join(FAKE_DIRECTORY, 'opencode-calls.jsonl');
const SESSIONS_PATH = path.join(FAKE_DIRECTORY, 'opencode-sessions.json');
const FEATURE_ISSUE_TITLE = 'Bulk archive of board cards';
const OPENCODE_1_SESSION_ID = 'ses_d8c07888cffed3oqGPFTIf5B46';
const MODEL_REFERENCE = 'anthropic/claude-opus-5-5#high';
const OPENCODE_1_SESSION_MODEL = { providerID: 'google-vertex-anthropic', id: 'claude-opus-5-5@default', variant: 'high' };
const CHATGPT_SIGN_IN = {
  id: 'openai',
  name: 'OpenAI',
  connections: [{ type: 'credential', id: 'cred_chatgpt', label: 'OAuth', method: 'oauth' }],
};
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const MONDAY_RELEASE = {
  id: 'monday-release',
  name: 'Monday release',
  prompt: 'Flip the release flags.',
  schedule: { kind: 'once', at: new Date(Date.now() + YEAR_MS).toISOString() },
  projectId: null,
  model: 'anthropic/claude-opus-5-5',
  variant: 'high',
  isAutoApproved: true,
  isEnabled: true,
  createdAt: new Date().toISOString(),
  lastScheduledFor: null,
  lastRun: null,
};
const WEEKLY_CLEANUP = { ...MONDAY_RELEASE, id: 'weekly-cleanup', name: 'Weekly cleanup', model: 'openai/gpt-5', variant: 'max' };

fs.writeFileSync(ACCOUNTS_PATH, JSON.stringify([CHATGPT_SIGN_IN]));
fs.writeFileSync(SESSIONS_PATH, JSON.stringify([{ id: OPENCODE_1_SESSION_ID, title: 'Bulk archive', model: OPENCODE_1_SESSION_MODEL }]));

export const scenario: ReviewScenario = {
  issue: 68,
  title: 'Move devaim to OpenCode 2',
  setup: [
    'devaim starts on demo data, with **Claude Opus 5.5** at the **High** effort as the default model of new projects.',
    'OpenCode is a test double that answers as OpenCode 2 for what devaim uses: the models, the config, the sessions and the sign-ins of its API. It records every command and every call of devaim.',
    'The agent, the reviews and the scheduled runs print what they received instead of working: the server they run on, the session they open, the model and the plugins.',
    'OpenCode 2 holds a ChatGPT sign-in, as if the user had signed in before.',
  ],
  notes: [
    'The real OpenCode 2.5.1, run by hand on a copy of an OpenCode 1 database in a temporary home, lists the OpenCode 1 sessions, resumes one with its history, and imports the keys and sign-ins of `auth.json`. The plugin was checked the same way, against a local fake model server: it writes `idle` after a finished run and `error` with the message of a failed one.',
    'The end-to-end test `test/e2e/opencode-2.e2e.test.ts` runs the OpenCode 2 binary bundled with the app, which reads the MCP server of an OpenCode 1 config.',
    'By hand, the real OpenCode 2.5.1 refused to resume an OpenCode 1 session on `google-vertex-anthropic` ("Model unavailable … use google-vertex/… instead"). On resume, devaim moved it to `google-vertex` for a project on the OpenCode default, and to the model of the project otherwise, dropping an effort that the model does not offer.',
  ],
  launch: {
    settings: { defaultModel: 'anthropic/claude-opus-5-5', defaultVariant: 'high' },
    environment: {
      DEVAIM_OPENCODE_BIN: ARGUMENTS_DOUBLE,
      DEVAIM_FAKE_OPENCODE_SESSIONS: SESSIONS_PATH,
      DEVAIM_FAKE_OPENCODE_ACCOUNTS: ACCOUNTS_PATH,
      DEVAIM_FAKE_OPENCODE_RECORD: CALLS_PATH,
    },
  },
  accessibility: { label: 'Settings → Connectors', open: openConnectors, selector: '.settings-section' },
  cases: [
    {
      name: 'The model list shows the names and efforts that OpenCode 2 gives',
      steps: 'Click **New project** and pick the issue #103. Open the pill of the agent, then read its **Model** and **Effort** lists.',
      expected: 'The models are grouped by provider with their names. The **Effort** list offers **High** and **Max**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const modelSelect = await openNewProjectModels(devaim, FEATURE_ISSUE_TITLE);
        const dialog = devaim.page.getByRole('dialog');
        await modelSelect.locator('option', { hasText: 'Claude Opus 5.5' }).waitFor({ state: 'attached' });
        const groups = await modelSelect
          .locator('optgroup')
          .evaluateAll((elements) => elements.map((group) => `${group.getAttribute('label')}: ${group.textContent}`));
        if (groups.join(' / ') !== 'Claude API: Claude Opus 5.5 / openai: GPT-5') throw new Error(`The groups are ${groups.join(' / ')}.`);
        const efforts = await dialog.getByRole('combobox', { name: 'Effort' }).locator('option').allTextContents();
        if (efforts.join(', ') !== 'Default, High, Max') throw new Error(`The efforts are ${efforts.join(', ')}.`);
        await capture('1-model-list', dialog);
      },
    },
    {
      name: 'The agent starts on a private OpenCode 2 server, with its model and the events plugin in the config',
      steps: 'Choose **Feature implementation**, create the project, then read the **Agent** tab.',
      expected:
        'The agent runs on a private server and opens a new session with the first prompt. The build agent gets `anthropic/claude-opus-5-5#high`, and the plugin `devaim-agent-events` loads.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await chooseProjectType(devaim, { workTitle: FEATURE_ISSUE_TITLE, typeLabel: 'domain.projectTypes.feature.label' });
        await confirmNewProject(devaim);
        const agent = devaim.page.locator('[id$="-panel-agent"] .xterm');
        await expectTerminalLines(agent, [
          'Runs on a private server (--standalone)',
          'Opens a new session',
          `Model: ${MODEL_REFERENCE}`,
          'Plugins: devaim-agent-events',
        ]);
        await capture('2-agent-starts', agent);
      },
    },
    {
      name: 'An agent session of OpenCode 1 on Claude through Vertex AI resumes after a restart, on the model of its project',
      steps:
        'Record on the project an OpenCode 1 session whose model is `google-vertex-anthropic/claude-opus-5-5@default` at High, as OpenCode 1 left it. Quit and reopen devaim, then open the project and read the **Agent** tab.',
      expected:
        'Before the agent resumed, devaim switched the session to the model of the project, `anthropic/claude-opus-5-5` at High, as OpenCode 2 no longer has `google-vertex-anthropic`. The agent opens the recorded session on a private server.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        recordAgentSession(devaim, OPENCODE_1_SESSION_ID);
        await devaim.restart();
        await findSidebarProject(devaim, FEATURE_ISSUE_TITLE).click();
        const agent = devaim.page.locator('[id$="-panel-agent"] .xterm');
        await expectTerminalLines(agent, [
          'Runs on a private server (--standalone)',
          `Opens session ${OPENCODE_1_SESSION_ID}`,
          `Model: ${MODEL_REFERENCE}`,
        ]);
        assertRecordedCall([
          'POST',
          `/api/session/${OPENCODE_1_SESSION_ID}/model`,
          JSON.stringify({ model: { providerID: 'anthropic', id: 'claude-opus-5-5', variant: 'high' } }),
        ]);
        await capture('3-agent-resumes', agent);
      },
    },
    {
      name: 'A model chosen in the project reaches the resumed session',
      steps:
        'In the header of the project, click the model. Choose **GPT-5** at the **High** effort, press Escape, then click **Restart agent** in the banner.',
      expected: 'The agent resumes the same session, now on `openai/gpt-5` at High, both in the config and in the session.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const header = devaim.page.locator('.project-workspace:visible .workspace-header');
        await (await openProjectModels(header)).selectOption('openai/gpt-5');
        await header.getByRole('combobox', { name: 'Effort' }).selectOption('high');
        await devaim.page.keyboard.press('Escape');
        await devaim.page.getByRole('button', { name: 'Restart agent' }).click();
        const agent = devaim.page.locator('[id$="-panel-agent"] .xterm');
        await expectTerminalLines(agent, [`Opens session ${OPENCODE_1_SESSION_ID}`, 'Model: openai/gpt-5#high']);
        assertRecordedCall([
          'POST',
          `/api/session/${OPENCODE_1_SESSION_ID}/model`,
          JSON.stringify({ model: { providerID: 'openai', id: 'gpt-5', variant: 'high' } }),
        ]);
        await capture('3-agent-resumes-on-new-model', agent);
        await (await openProjectModels(header)).selectOption('anthropic/claude-opus-5-5');
        await header.getByRole('combobox', { name: 'Effort' }).selectOption('high');
        await devaim.page.keyboard.press('Escape');
        await devaim.page.getByRole('button', { name: 'Restart agent' }).click();
        await expectTerminalLines(agent, [`Model: ${MODEL_REFERENCE}`]);
      },
    },
    {
      name: 'A review runs in its own session on a private server, without the events plugin',
      steps: 'In the project, open the **Review** tab and click **Run** on **Functional review**.',
      expected: 'The review session runs on a private server, in a new session, with the model of the project and no plugin.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('tab', { name: 'Review' }).click();
        await devaim.page
          .locator('.review-row', { hasText: 'Functional review' })
          .getByRole('button', { name: /^Run(:|$)/ })
          .click();
        const session = devaim.page.locator('.review-viewer .xterm');
        await expectTerminalLines(session, [
          'Runs on a private server (--standalone)',
          'Opens a new session',
          `Model: ${MODEL_REFERENCE}`,
          'Plugins: none',
        ]);
        await capture('4-review-session', devaim.page.locator('.review-viewer'));
      },
    },
    {
      name: 'A scheduled task runs on a private server, with the effort in the model',
      steps:
        'Add the task **Monday release**, due in a year, with Claude Opus 5.5 at the High effort. Open **Scheduled tasks**, click **Run now**, then **Log**.',
      expected:
        'The run log shows a private server, the model `anthropic/claude-opus-5-5#high`, as OpenCode 2 has no `--variant`, and the auto-approval.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        fs.writeFileSync(path.join(devaim.rootPath, 'user-data', 'scheduled-tasks.json'), JSON.stringify([MONDAY_RELEASE]));
        await devaim.page.locator('.sidebar').getByRole('button', { name: 'Scheduled tasks' }).click();
        const card = devaim.page.locator('article', { hasText: MONDAY_RELEASE.name });
        await card.getByRole('button', { name: 'Run now' }).click();
        await card.getByRole('button', { name: 'Log' }).click();
        const log = devaim.page.getByLabel('Run log');
        await log.getByText(`Model: ${MODEL_REFERENCE}`).waitFor();
        await log.getByText('Runs on a private server (--standalone)').waitFor();
        await log.getByText('Auto-approves permissions: yes').waitFor();
        await capture('5-scheduled-run-log', devaim.page.locator('main.workspace-host'));
      },
    },
    {
      name: 'A scheduled task at an effort that the model no longer offers runs at the default effort, and says so',
      steps:
        'Add the task **Weekly cleanup**, with GPT-5 at the Max effort, which OpenCode 2 does not offer for it. Click **Run now** on it, then **Log**.',
      expected: 'The run log starts with a note that devaim ran the task without the effort max, and the model is `openai/gpt-5`.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        fs.writeFileSync(path.join(devaim.rootPath, 'user-data', 'scheduled-tasks.json'), JSON.stringify([MONDAY_RELEASE, WEEKLY_CLEANUP]));
        await devaim.page.locator('.sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
        await devaim.page.locator('.sidebar').getByRole('button', { name: 'Scheduled tasks' }).click();
        const card = devaim.page.locator('article', { hasText: WEEKLY_CLEANUP.name });
        await card.getByRole('button', { name: 'Run now' }).click();
        await card.getByRole('button', { name: 'Log' }).click();
        const log = devaim.page.getByLabel('Run log');
        await log.getByText('devaim ran this task without the effort max, which openai/gpt-5 does not offer.').waitFor();
        const logText = (await log.textContent()) ?? '';
        if (!logText.includes('Model: openai/gpt-5\n')) throw new Error(`The run log says: ${logText}`);
        await capture('5-scheduled-run-without-effort', devaim.page.locator('main.workspace-host'));
      },
    },
    {
      name: 'The connectors list the MCP servers of the OpenCode 2 config',
      steps:
        'Write a remote server `sentry` in `~/.config/opencode/opencode.json`, in the OpenCode 2 shape, under `mcp.servers`. Open **Settings → Connectors**.',
      expected:
        'The `sentry` card shows **Remote**, **OpenCode**, **On** and **Log in**. devaim read the config from the config API of a private server.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        writeGlobalConfig(devaim, { mcp: { servers: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } } } });
        await openConnectors(devaim);
        const card = findServerCard(devaim.page, 'sentry');
        for (const text of ['Remote', 'OpenCode', 'On']) await card.getByText(text, { exact: true }).waitFor();
        await card.getByRole('button', { name: 'Log in' }).waitFor();
        assertRecordedCall(['GET', '/api/config']);
        await capture('6-connectors', devaim.page.locator('.settings-section:visible'));
      },
    },
    {
      name: 'Adding a recommended connector keeps the config readable by OpenCode 1',
      steps: 'Under **Recommended: browser control**, click **Add** next to **Browser (Playwright)**.',
      expected: 'The `playwright` card appears. The config holds it as `mcp.playwright`, the shape OpenCode 1 reads, and keeps `sentry`.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.locator('li.connector', { hasText: 'Browser (Playwright)' }).getByRole('button', { name: 'Add' }).click();
        await findServerCard(devaim.page, 'playwright').waitFor();
        const { mcp } = readGlobalConfig(devaim);
        if (!mcp?.playwright || !mcp.servers?.sentry) throw new Error(`The mcp entry holds ${Object.keys(mcp ?? {}).join(', ')}.`);
        await capture('7-recommended-connector', devaim.page.locator('.settings-section:visible'));
      },
    },
    {
      name: 'The form refuses a host without https://, adds an MCP server, and logging in to a remote one runs on a private server',
      steps:
        'In **Add an MCP server**, enter `docs` and `docs.example.dev/mcp`, then click **Add the server**. Enter `everything` and `npx -y "@modelcontextprotocol/server-everything"`, then click **Add the server**. Click **Log in** on the `sentry` card.',
      expected:
        'devaim refuses the host, marks **URL or command** as invalid and moves the focus to it. Then it says **Added everything.**, the `everything` card appears, and the config holds it as `mcp.everything`, without the quotes. The terminal runs `opencode mcp auth sentry --standalone`.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const nameInput = devaim.page.getByLabel('Name', { exact: true });
        const targetInput = devaim.page.getByLabel('URL or command');
        await nameInput.fill('docs');
        await targetInput.fill('docs.example.dev/mcp');
        await devaim.page.getByRole('button', { name: 'Add the server' }).click();
        await devaim.page.getByRole('alert').getByText('docs.example.dev/mcp looks like a web address.', { exact: false }).waitFor();
        const isTargetMarked = await targetInput.evaluate(
          (input) => input === document.activeElement && input.getAttribute('aria-invalid') === 'true',
        );
        if (!isTargetMarked) throw new Error('The URL or command field is not focused and marked as invalid.');
        await capture('8-mcp-form-refusal', devaim.page.locator('form', { has: targetInput }));
        await nameInput.fill('everything');
        await targetInput.fill('npx -y "@modelcontextprotocol/server-everything"');
        await devaim.page.getByRole('button', { name: 'Add the server' }).click();
        await devaim.page.getByRole('status').getByText('Added everything.').waitFor();
        await findServerCard(devaim.page, 'everything').getByText('npx @modelcontextprotocol/server-everything').waitFor();
        const { command } = (readGlobalConfig(devaim).mcp?.everything ?? {}) as { command?: string[] };
        if (JSON.stringify(command) !== JSON.stringify(['npx', '-y', '@modelcontextprotocol/server-everything']))
          throw new Error(`The config holds the command ${JSON.stringify(command)}.`);
        await capture('8-mcp-form', devaim.page.locator('.settings-section:visible'));
        await findServerCard(devaim.page, 'sentry').getByRole('button', { name: 'Log in' }).click();
        await devaim.page.getByText('OpenCode test double: mcp auth sentry --standalone').waitFor();
      },
    },
    {
      name: 'Model providers show the ChatGPT sign-in that OpenCode 2 keeps, and Disconnect signs out of it',
      steps: 'Open **Settings → Model providers**, then click **Disconnect** on the ChatGPT card and confirm.',
      expected:
        'The ChatGPT card first shows **Signed in**, then **Not connected**. devaim removed the sign-in `cred_chatgpt` through the API of OpenCode.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openSettingsSection(devaim, 'Model providers');
        const card = devaim.page.locator('.provider-card', { has: devaim.page.getByRole('heading', { name: 'ChatGPT', exact: true }) });
        await card.getByText('Signed in', { exact: true }).waitFor();
        await capture('9-chatgpt-signed-in', card);
        await answerNextConfirmation(devaim.app, true);
        await card.getByRole('button', { name: 'Disconnect' }).click();
        await card.getByText('Not connected', { exact: true }).waitFor();
        assertRecordedCall(['DELETE', '/api/credential/cred_chatgpt']);
      },
    },
    {
      name: 'The provider sign-in runs on a private server',
      steps: 'Click **Sign in** on the ChatGPT card.',
      expected: 'The terminal runs `opencode auth login --standalone`, and the card tells to pick OpenAI, then **Sign in with ChatGPT**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const card = devaim.page.locator('.provider-card', { has: devaim.page.getByRole('heading', { name: 'ChatGPT', exact: true }) });
        await card.getByRole('button', { name: 'Sign in to ChatGPT', exact: true }).click();
        await devaim.page.getByText('OpenCode test double: auth login --standalone').waitFor();
        await devaim.page.getByText('Pick OpenAI, then Sign in with ChatGPT. Your browser opens to sign in.').first().waitFor();
        await capture('10-provider-sign-in', devaim.page.locator('.settings-section:visible'));
      },
    },
  ],
};

async function openConnectors(devaim: DevaimSession): Promise<void> {
  await openSettingsSection(devaim, 'Connectors');
  await devaim.page.locator('.connector-card').first().waitFor();
}

function findServerCard(page: Page, name: string): Locator {
  return page.locator('article.connector-card', { has: page.getByRole('heading', { name, exact: true }) });
}

async function expectTerminalLines(terminal: Locator, lines: string[]): Promise<void> {
  for (const line of lines) await terminal.getByText(line, { exact: true }).first().waitFor();
}

function recordAgentSession(devaim: DevaimSession, agentSessionId: string): void {
  const projectsPath = path.join(devaim.rootPath, 'user-data', 'projects.json');
  const projects = JSON.parse(fs.readFileSync(projectsPath, 'utf8')) as Project[];
  fs.writeFileSync(
    projectsPath,
    JSON.stringify(projects.map((project) => (project.issue.title === FEATURE_ISSUE_TITLE ? { ...project, agentSessionId } : project))),
  );
}

function writeGlobalConfig(devaim: DevaimSession, config: unknown): void {
  const configDirectory = path.join(devaim.rootPath, 'home', '.config', 'opencode');
  fs.mkdirSync(configDirectory, { recursive: true });
  fs.writeFileSync(path.join(configDirectory, 'opencode.json'), JSON.stringify(config));
}

function readGlobalConfig(devaim: DevaimSession): { mcp?: { servers?: Record<string, unknown>; [name: string]: unknown } } {
  return JSON.parse(fs.readFileSync(path.join(devaim.rootPath, 'home', '.config', 'opencode', 'opencode.json'), 'utf8'));
}

function assertRecordedCall(expectedCall: string[]): void {
  const calls = fs
    .readFileSync(CALLS_PATH, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.stringify(JSON.parse(line)));
  if (!calls.includes(JSON.stringify(expectedCall))) throw new Error(`devaim never ran opencode ${expectedCall.join(' ')}.`);
}
