import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from 'playwright';
import { type DevaimSession, answerNextConfirmation } from '#e2e-support/launch-devaim.ts';
import { chooseProjectType, confirmNewProject, openNewProjectModels, sendToAgent, waitForAgent } from '#e2e-support/project-steps.ts';
import { openSettingsSection } from '#e2e-support/settings-steps.ts';
import { createUnmanagedTemporaryDirectory } from '#test-support/temporary.ts';
import type { ReviewScenario } from '../review-kit.ts';

const ROOT_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const LAUNCH_DOUBLE = path.join(ROOT_DIRECTORY, 'scripts', 'functional-review', 'doubles', 'opencode-claude-agent');
const FAKE_DIRECTORY = createUnmanagedTemporaryDirectory('devaim-review-69-');
const ACCOUNTS_PATH = path.join(FAKE_DIRECTORY, 'opencode-accounts.json');
const CALLS_PATH = path.join(FAKE_DIRECTORY, 'opencode-calls.jsonl');
const FEATURE_ISSUE_TITLE = 'Bulk archive of board cards';
const CLAUDE_PATH_LINE = 'Claude Code: ~/.local/bin/claude';
const MODEL_LINE = 'Model: claude-agent/opus#high';
const CLAUDE_API_KEY = 'sk-ant-api03-functional-review-0123456789';
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const MONDAY_RELEASE = {
  id: 'monday-release',
  name: 'Monday release',
  prompt: 'Flip the release flags.',
  schedule: { kind: 'once', at: new Date(Date.now() + YEAR_MS).toISOString() },
  projectId: null,
  model: 'claude-agent/opus',
  variant: 'high',
  isAutoApproved: true,
  isEnabled: true,
  createdAt: new Date().toISOString(),
  lastScheduledFor: null,
  lastRun: null,
};

const KEY_CHECK = { ...MONDAY_RELEASE, id: 'key-check', name: 'Key check' };

fs.writeFileSync(ACCOUNTS_PATH, '[]');

export const scenario: ReviewScenario = {
  issue: 69,
  title: 'Use a Claude Pro, Max or Ultra subscription through the Claude Agent provider',
  setup: [
    'devaim starts on demo data, with no Claude Code on the computer and no provider connected.',
    'The installer of Claude Code is a local fake of `https://claude.ai/install.sh`: it puts a Claude Code test double in `~/.local/bin`, which is not on the PATH of the app. The double answers `claude auth status`, and `claude auth login` signs in to a Max plan without a browser.',
    'OpenCode is a test double that answers as OpenCode 2.5.1 for the Claude Agent provider: connecting it runs `claude auth status` with `OPENCODE_CLAUDE_PATH`, then lists Opus 5.5, Sonnet 5.5 and Haiku 5.5 after a second and a half. It records every command and request devaim sends.',
    'The agent, the reviews and the scheduled runs print the model they got and the `claude` that OpenCode would run, instead of working.',
  ],
  notes: [
    'The real OpenCode 2.5.1, run by hand in a temporary home with a fake `claude` that speaks the protocol of the Claude Agent SDK, lists no Claude Agent model before the connection, then Opus 5.5, Sonnet 5.5 and Haiku 5.5 about a second after `POST /api/integration/claude-agent/connect/external`. A second OpenCode server lists them at once, and `auth list` shows the login as an `external` credential. No prompt was sent, and no real Claude Code ran.',
    'The test harness forces the path of `claude` with `DEVAIM_CLAUDE_BIN`, so that no case can reach the Claude Code of the computer. The search of the PATH, then `~/.local/bin`, then the global folder of npm is covered by the unit and integration tests.',
  ],
  launch: {
    environment: {
      DEVAIM_OPENCODE_BIN: LAUNCH_DOUBLE,
      DEVAIM_FAKE_OPENCODE_ACCOUNTS: ACCOUNTS_PATH,
      DEVAIM_FAKE_OPENCODE_RECORD: CALLS_PATH,
    },
  },
  accessibility: { label: 'Settings → Model providers', open: openModelProviders, selector: '.settings-section' },
  cases: [
    {
      name: 'Model providers offers Claude Code (via OpenCode), above the Claude API',
      steps: 'Open **Settings → Model providers**.',
      expected:
        'Under Vertex AI, the **Claude Code (via OpenCode)** card says it uses your existing Claude Code installation through OpenCode, and shows three steps. Only **Install Claude Code** has a button. The Claude API card comes later, under **Other providers**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openModelProviders(devaim);
        const card = findClaudeSubscriptionCard(devaim.page);
        await card
          .getByText("Use your existing Claude Code installation through OpenCode's claude-agent provider.", { exact: false })
          .waitFor();
        await expectStepButtons(card, ['Install']);
        await expectAbove(card, findProviderCard(devaim.page, 'Claude API'));
        await capture('1-claude-code-missing', card);
      },
    },
    {
      name: 'Install Claude Code in a terminal of devaim',
      steps: 'Click **Install** in the **Claude Code (via OpenCode)** card.',
      expected:
        'The terminal under the cards runs the installer of Anthropic, which puts `claude` in `~/.local/bin`. The first step is checked, and **Sign in** appears.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const card = findClaudeSubscriptionCard(devaim.page);
        await card.getByRole('button', { name: 'Install Claude Code', exact: true }).click();
        await devaim.page.locator('.inline-terminal').getByText('Claude Code successfully installed!').waitFor();
        await expectStepButtons(card, ['Sign in']);
        await capture('2-claude-code-installed', devaim.page.locator('.settings-section:visible'));
      },
    },
    {
      name: 'Sign in to Claude Code with claude auth login, and see the plan',
      steps: 'Click **Sign in** in the card.',
      expected:
        'The terminal runs `claude auth login` with the `claude` of `~/.local/bin`. The second step is checked with **Plan: Max**, and **Connect** appears.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const card = findClaudeSubscriptionCard(devaim.page);
        await card.getByRole('button', { name: 'Sign in to Claude Code', exact: true }).click();
        await devaim.page.locator('.inline-terminal').getByText('Login successful.').waitFor();
        await card.getByText('Plan: Max', { exact: true }).waitFor();
        await expectStepButtons(card, ['Connect']);
        await capture('3-signed-in', card);
      },
    },
    {
      name: 'Connect the agents: OpenCode checks the login and lists the Claude models',
      steps: 'Click **Connect** in the card, and wait.',
      expected:
        'The button says **Connecting…** and the card explains that OpenCode checks the login and loads the models. Then the card shows **Connected** with the three steps checked, and **Disconnect**. devaim connected the `claude-login` method of `claude-agent` on a private OpenCode server, with no key.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const card = findClaudeSubscriptionCard(devaim.page);
        await card.getByRole('button', { name: 'Connect Claude Code (via OpenCode)', exact: true }).click();
        await card.getByRole('button', { name: 'Connecting… to Claude Code (via OpenCode)', exact: true }).waitFor();
        await capture('4-connecting', card);
        await card.getByText('Connected', { exact: true }).waitFor();
        await card.getByRole('button', { name: 'Disconnect Claude Code (via OpenCode)', exact: true }).waitFor();
        assertRecordedCall(['POST', '/api/integration/claude-agent/connect/external', JSON.stringify({ methodID: 'claude-login' })]);
        await capture('4-connected', card);
      },
    },
    {
      name: 'The model pickers group the Claude models under Claude Code (via OpenCode), with their efforts',
      steps: 'Click **New project** and pick the issue #103. Open the pill of the agent, then pick **Opus 5.5** in **Model**.',
      expected:
        'The list has a **Claude Code (via OpenCode)** group with Haiku 5.5, Opus 5.5 and Sonnet 5.5. The **Effort** list offers Low, Medium, High, Xhigh and Max.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const modelSelect = await openNewProjectModels(devaim, FEATURE_ISSUE_TITLE);
        const dialog = devaim.page.getByRole('dialog');
        const group = modelSelect.locator('optgroup[label="Claude Code (via OpenCode)"]');
        await group.locator('option', { hasText: 'Opus 5.5' }).waitFor({ state: 'attached' });
        const models = await group.locator('option').allTextContents();
        if (models.join(', ') !== 'Haiku 5.5, Opus 5.5, Sonnet 5.5') throw new Error(`The group holds ${models.join(', ')}.`);
        await modelSelect.selectOption('claude-agent/opus');
        const efforts = await dialog.getByRole('combobox', { name: 'Effort' }).locator('option').allTextContents();
        if (efforts.join(', ') !== 'Default, Low, Medium, High, Xhigh, Max') throw new Error(`The efforts are ${efforts.join(', ')}.`);
        await capture('5-model-list', dialog);
      },
    },
    {
      name: 'The agent runs on the Claude model, with the path of claude',
      steps: 'Choose the **High** effort and **Feature implementation**, create the project, then ask its agent to describe its launch.',
      expected:
        'The agent gets `claude-agent/opus#high`, and OpenCode gets `~/.local/bin/claude` in `OPENCODE_CLAUDE_PATH`, although `~/.local/bin` is not on the PATH of the app.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('dialog').getByRole('combobox', { name: 'Effort' }).selectOption('high');
        await chooseProjectType(devaim, { workTitle: FEATURE_ISSUE_TITLE, typeLabel: 'domain.projectTypes.feature.label' });
        await confirmNewProject(devaim);
        const agent = await waitForAgent(devaim.page);
        await sendToAgent(devaim.page, 'Describe the launch.');
        await expectLines(agent, [MODEL_LINE, CLAUDE_PATH_LINE]);
        await capture('6-agent', agent);
      },
    },
    {
      name: 'A review runs on the Claude model, with the path of claude',
      steps: 'In the project, open the **Review** tab and click **Run** on **Functional review**.',
      expected: 'The review session gets `claude-agent/opus#high` and `~/.local/bin/claude`.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('tab', { name: 'Review' }).click();
        await devaim.page
          .locator('.review-row', { hasText: 'Functional review' })
          .getByRole('button', { name: /^Run(:|$)/ })
          .click();
        const session = devaim.page.locator('.review-viewer .xterm');
        await expectLines(session, [MODEL_LINE, CLAUDE_PATH_LINE]);
        await capture('7-review', devaim.page.locator('.review-viewer'));
      },
    },
    {
      name: 'A scheduled task runs on the Claude model, with the path of claude',
      steps: 'Add the task **Monday release** on Opus 5.5 at the High effort. Open **Scheduled tasks**, click **Run now**, then **Log**.',
      expected: 'The run log shows `claude-agent/opus#high` and `~/.local/bin/claude`.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        fs.writeFileSync(path.join(devaim.rootPath, 'user-data', 'scheduled-tasks.json'), JSON.stringify([MONDAY_RELEASE]));
        await devaim.page.locator('.sidebar').getByRole('button', { name: 'Scheduled tasks' }).click();
        const card = devaim.page.locator('article', { hasText: MONDAY_RELEASE.name });
        await card.getByRole('button', { name: 'Run now' }).click();
        await card.getByRole('button', { name: 'Log' }).click();
        const log = devaim.page.getByLabel('Run log');
        await log.getByText(MODEL_LINE).waitFor();
        await log.getByText(CLAUDE_PATH_LINE).waitFor();
        await capture('8-scheduled-run', devaim.page.locator('main.workspace-host'));
      },
    },
    {
      name: 'The Claude API card points existing Claude Code logins to Claude Code (via OpenCode)',
      steps: 'Open **Settings → Model providers** and read the **Claude API** card.',
      expected: 'It says that the key is pay as you go, and points existing Claude Code logins to **Claude Code (via OpenCode)**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openModelProviders(devaim);
        const card = findProviderCard(devaim.page, 'Claude API');
        await card
          .getByText(
            'Pay as you go with an API key. To use an existing Claude Code login through OpenCode, use Claude Code (via OpenCode) instead.',
          )
          .waitFor();
        if ((await devaim.page.getByText('does not allow Claude Pro', { exact: false }).count()) > 0)
          throw new Error('The page still says that Anthropic does not allow the Claude Pro sign-in.');
        await capture('9-claude-api', card);
      },
    },
    {
      name: 'devaim stores no Claude token',
      steps: 'Read the **Claude Code (via OpenCode)** card, the settings of devaim and what devaim sent to OpenCode.',
      expected:
        'The card says that authentication stays in Claude Code and OpenCode. The keys and secrets that devaim saved hold nothing for Claude, and devaim sent OpenCode no key, only the `claude-login` method.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const card = findClaudeSubscriptionCard(devaim.page);
        await card
          .getByText('devaim stores no Claude token: authentication stays in Claude Code and OpenCode.', { exact: false })
          .waitFor();
        const { providerKeys = {}, secrets = {} } = JSON.parse(
          fs.readFileSync(path.join(devaim.rootPath, 'user-data', 'settings.json'), 'utf8'),
        ) as {
          providerKeys?: Record<string, string>;
          secrets?: Record<string, string>;
        };
        const savedSecretNames = [...Object.keys(providerKeys), ...Object.keys(secrets)];
        if (savedSecretNames.some((name) => /claude|anthropic/i.test(name)))
          throw new Error(`devaim saved ${savedSecretNames.join(', ')}.`);
        const connectBodies = readRecordedCalls().filter(([method, route]) => method === 'POST' && route?.includes('/connect/'));
        if (connectBodies.some((call) => call.length !== 3 || call[2] !== JSON.stringify({ methodID: 'claude-login' })))
          throw new Error(`devaim sent ${JSON.stringify(connectBodies)} to OpenCode.`);
        await capture('10-no-token', card);
      },
    },
    {
      name: 'Disconnect stops the agents from using the plan, and Claude Code stays signed in',
      steps: 'Click **Disconnect** in the card and confirm. Then open **Settings → Accounts**.',
      expected:
        'The card shows **Not connected**, with the sign-in step still checked and **Connect** offered again. **Accounts** still shows Claude as **Signed in** with the **Max plan**, and **Log out** is there.',
      async run({ devaim, capture }) {
        const card = findClaudeSubscriptionCard(devaim.page);
        await answerNextConfirmation(devaim.app, true);
        await card.getByRole('button', { name: 'Disconnect Claude Code (via OpenCode)', exact: true }).click();
        await card.getByRole('button', { name: 'Connect Claude Code (via OpenCode)', exact: true }).waitFor();
        await card.getByText('Plan: Max', { exact: true }).waitFor();
        await openSettingsSection(devaim, 'Accounts');
        const claudeAccount = devaim.page.locator('.card', { has: devaim.page.getByRole('heading', { name: 'Claude', exact: true }) });
        await claudeAccount.getByText('Signed in', { exact: true }).waitFor();
        await claudeAccount.getByText('Max plan', { exact: false }).waitFor();
        await claudeAccount.getByRole('button', { name: 'Log out' }).waitFor();
        await capture('11-accounts', claudeAccount);
      },
    },
    {
      name: 'A saved Claude API key stays out of the environment that Claude Code inherits',
      steps:
        'Copy a Claude API key and click **Paste key from clipboard** on the **Claude API** card. Add the task **Key check** on Opus 5.5, open **Scheduled tasks**, click **Run now** on it, then **Log**.',
      expected:
        'OpenCode gets the key in its config, for the Claude API models, and the environment of OpenCode, which the `claude` of Claude Code (via OpenCode) inherits, holds no `ANTHROPIC_API_KEY`. So Claude Code uses its saved login, not the key.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openModelProviders(devaim);
        await runWithClipboardText(devaim, CLAUDE_API_KEY, async () => {
          await findProviderCard(devaim.page, 'Claude API').getByRole('button', { name: 'Paste key from clipboard' }).click();
          await findProviderCard(devaim.page, 'Claude API').getByText('API key', { exact: true }).waitFor();
        });
        fs.writeFileSync(path.join(devaim.rootPath, 'user-data', 'scheduled-tasks.json'), JSON.stringify([MONDAY_RELEASE, KEY_CHECK]));
        await devaim.page.locator('.sidebar').getByRole('button', { name: 'Scheduled tasks' }).click();
        const card = devaim.page.locator('article', { hasText: KEY_CHECK.name });
        await card.getByRole('button', { name: 'Run now' }).click();
        await card.getByRole('button', { name: 'Log' }).click();
        const log = devaim.page.getByLabel('Run log');
        await log.getByText('Claude API key in the OpenCode config: yes').waitFor();
        await log.getByText('ANTHROPIC_API_KEY that Claude Code inherits: none').waitFor();
        await capture('12-key-out-of-the-environment', devaim.page.locator('main.workspace-host'));
      },
    },
    {
      name: 'The help and the changelog explain the Claude subscription, in English and French',
      steps: 'Open **Help → Settings**. Read the French help page and the changelog.',
      expected:
        'The help has **Walkthrough: use your Claude subscription**, with the three steps and the usage that counts against the plan, and its French twin. The changelog has the line under **Added**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.locator('.sidebar').getByRole('button', { name: 'Help', exact: true }).click();
        await devaim.page.getByRole('navigation', { name: 'Help pages' }).getByRole('button', { name: 'Settings', exact: true }).click();
        const heading = devaim.page.getByRole('heading', { name: 'Walkthrough: use your Claude subscription' });
        await heading.scrollIntoViewIfNeeded();
        await capture('13-help');
        const frenchHelp = fs.readFileSync(path.join(ROOT_DIRECTORY, 'docs', 'help', 'fr', 'settings.md'), 'utf8');
        if (!frenchHelp.includes('### Pas à pas\u00a0: utiliser votre abonnement Claude'))
          throw new Error('The French help has no Claude subscription section.');
        const unreleased = fs.readFileSync(path.join(ROOT_DIRECTORY, 'CHANGELOG.md'), 'utf8').split('## [0.')[0] ?? '';
        if (!unreleased.includes('### Added\n\n- **Claude subscription**'))
          throw new Error('The changelog has no Claude subscription line under Added.');
      },
    },
  ],
};

async function openModelProviders(devaim: DevaimSession): Promise<void> {
  await openSettingsSection(devaim, 'Model providers');
  await findClaudeSubscriptionCard(devaim.page).getByRole('heading', { name: 'Claude Code (via OpenCode)' }).waitFor();
}

function findClaudeSubscriptionCard(page: Page): Locator {
  return page.locator('article.card', { has: page.getByRole('heading', { name: 'Claude Code (via OpenCode)', exact: true }) });
}

function findProviderCard(page: Page, label: string): Locator {
  return page.locator('.provider-card', { has: page.getByRole('heading', { name: label, exact: true }) });
}

async function expectStepButtons(card: Locator, labels: string[]): Promise<void> {
  await card.locator('.setup-step button', { hasText: labels[0] }).waitFor();
  const buttons = await card.locator('.setup-step button').allTextContents();
  if (buttons.join(', ') !== labels.join(', ')) throw new Error(`The steps offer ${buttons.join(', ') || 'no button'}.`);
}

async function expectAbove(upper: Locator, lower: Locator): Promise<void> {
  const [upperBox, lowerBox] = await Promise.all([upper.boundingBox(), lower.boundingBox()]);
  if (!upperBox || !lowerBox || upperBox.y >= lowerBox.y)
    throw new Error('The Claude Code (via OpenCode) card is not above the Claude API card.');
}

async function expectLines(place: Locator, lines: string[]): Promise<void> {
  for (const line of lines) await place.getByText(line, { exact: true }).first().waitFor();
}

async function runWithClipboardText(devaim: DevaimSession, text: string, run: () => Promise<void>): Promise<void> {
  const savedText = await devaim.app.evaluate(({ clipboard }) => clipboard.readText());
  await devaim.app.evaluate(({ clipboard }, value) => clipboard.writeText(value), text);
  try {
    await run();
  } finally {
    await devaim.app.evaluate(({ clipboard }, value) => clipboard.writeText(value), savedText);
  }
}

function readRecordedCalls(): string[][] {
  if (!fs.existsSync(CALLS_PATH)) return [];
  return fs
    .readFileSync(CALLS_PATH, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string[]);
}

function assertRecordedCall(expectedCall: string[]): void {
  if (!readRecordedCalls().some((call) => JSON.stringify(call) === JSON.stringify(expectedCall)))
    throw new Error(`devaim never sent ${expectedCall.join(' ')} to OpenCode.`);
}
