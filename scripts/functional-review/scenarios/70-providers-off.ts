import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from 'playwright';
import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import {
  chooseProjectType,
  confirmNewProject,
  findSidebarProject,
  openNewProjectModels,
  openProjectModels,
  sendToAgent,
  waitForAgent,
} from '#e2e-support/project-steps.ts';
import { openSettingsSection } from '#e2e-support/settings-steps.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createUnmanagedTemporaryDirectory } from '#test-support/temporary.ts';
import type { ReviewScenario } from '../review-kit.ts';

const ROOT_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const LAUNCH_DOUBLE = path.join(ROOT_DIRECTORY, 'scripts', 'functional-review', 'doubles', 'opencode-providers-off');
const OPUS = { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5' };
const GPT = { id: 'openai/gpt-5', name: 'GPT-5' };
const TURNED_OFF_MESSAGE = `${OPUS.id} is turned off. Pick another model, or turn Claude API back on in Settings.`;
const CLAUDE_API_KEY = 'sk-ant-api03-functional-review-0123456789';
const FEATURE_ISSUE_TITLE = 'Bulk archive of board cards';
const BADGES_PROJECT = generateProject({
  issue: { source: 'github', key: 'acme/demo#104', number: 104, title: 'Team badges', url: 'https://github.com/acme/demo/issues/104' },
  branch: 'dev-104-team-badges',
  worktreePath: createUnmanagedTemporaryDirectory('devaim-review-70-'),
  model: OPUS.id,
  variant: 'high',
});
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const MONDAY_RELEASE = {
  id: 'monday-release',
  name: 'Monday release',
  prompt: 'Flip the release flags.',
  schedule: { kind: 'once', at: new Date(Date.now() + YEAR_MS).toISOString() },
  projectId: null,
  model: OPUS.id,
  variant: 'high',
  isAutoApproved: true,
  isEnabled: true,
  createdAt: new Date().toISOString(),
  lastScheduledFor: null,
  lastRun: null,
};
const WEEKLY_CLEANUP = { ...MONDAY_RELEASE, id: 'weekly-cleanup', name: 'Weekly cleanup', model: GPT.id, variant: null };
const FREE_MODEL = { id: 'opencode/big-pickle', name: 'Big Pickle' };
const FREE_MODEL_CHECK = { ...MONDAY_RELEASE, id: 'free-model-check', name: 'Free model check', model: FREE_MODEL.id, variant: null };
const FREE_MODEL_MESSAGE = `${FREE_MODEL.id} is one of the OpenCode free models, which are turned off. Pick another model, or turn them on in Settings → Model providers.`;

export const scenario: ReviewScenario = {
  issue: 70,
  title: 'Turn model providers off without losing their sign-in',
  setup: [
    'devaim starts on demo data, with **Claude Opus 5.5** at the **High** effort as the default model of new projects, and the project **Team badges** on Claude Opus 5.5.',
    'OpenCode is a test double that answers as OpenCode 2.5.1 for the model list: it leaves out the models of every provider that the config denies with `provider.use`, as the real one does.',
    'The agent, the reviews and the scheduled runs print the model, the providers that the config denies and whether `OPENCODE_DISABLE_FREE_MODELS` hides the free models, instead of working.',
    'The OpenCode double lists one free model, **Big Pickle** (`opencode/big-pickle`), unless `OPENCODE_DISABLE_FREE_MODELS` hides it. The free models switch has never been saved, as for every user before this change.',
  ],
  notes: [
    'The real OpenCode 2.5.1, run without a prompt in a temporary home, lists 11 free `opencode` models with the config that devaim builds when every provider and the free models are on. It lists none once `opencode` is turned off, and none with the free models off, which is now the default. With a Mistral key in the environment, it lists 16 Mistral models, and none of them once `mistral` is turned off, although the key is still there.',
    'Turning a provider off denies `provider.use` and `websearch.use` for it in the OpenCode config: the Claude Agent and OpenCode integrations also add a web search under their provider id.',
  ],
  launch: {
    settings: { defaultModel: OPUS.id, defaultVariant: 'high' },
    userDataFiles: { 'projects.json': [BADGES_PROJECT] },
    environment: { DEVAIM_OPENCODE_BIN: LAUNCH_DOUBLE, DEVAIM_FAKE_OPENCODE_FREE_MODELS: '1' },
  },
  accessibility: {
    label: 'Settings → Model providers, with Vertex AI turned off and the free models on',
    open: openModelProvidersWithVertexOff,
    selector: '.settings-section',
  },
  cases: [
    {
      name: 'Each model provider has a switch, on by default, and the free models are off',
      steps: 'Open **Settings → Model providers**, then **Settings → Local models**.',
      expected:
        'Vertex AI, Claude Code (via OpenCode) and each of the other providers have a switch at the top right of their card, named "Use" and the provider for screen readers, all on. So does **Ollama**, in **Local models**. **OpenCode free models**, at the top, is off, and says that they send prompts to third parties.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openModelProviders(devaim);
        const switches = devaim.page.locator('.settings-section:visible').getByRole('switch');
        const names = await switches.evaluateAll((elements) => elements.map((element) => element.getAttribute('aria-label') ?? ''));
        for (const name of ['Use Vertex AI', 'Use Claude Code (via OpenCode)', 'Use ChatGPT', 'Use Claude API', 'Use DeepSeek'])
          if (!names.includes(name)) throw new Error(`No ${name} switch among ${names.join(', ')}.`);
        await expectAllChecked(devaim.page.locator('.settings-section:visible').getByRole('switch', { name: /^Use / }));
        const freeModels = devaim.page.getByRole('switch', { name: /^OpenCode free models/ });
        if (await freeModels.isChecked()) throw new Error('The free models are on.');
        await devaim.page.getByText('They send your prompts to third parties', { exact: false }).waitFor();
        await capture('1-switches', devaim.page.locator('.settings-section:visible'));
        await openSettingsSection(devaim, 'Local models');
        await expectAllChecked(devaim.page.getByRole('switch', { name: 'Use Ollama' }));
      },
    },
    {
      name: 'Turn Claude API off and keep its key',
      steps: 'Copy a Claude API key and click **Paste key from clipboard** on the **Claude API** card. Then turn **Use Claude API** off.',
      expected:
        'The card shows **API key** and **Off**. **Get a key** and **Paste key from clipboard** are dimmed, **Disconnect** stays usable, and the key is still saved.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openModelProviders(devaim);
        const card = findProviderCard(devaim.page, 'Claude API');
        await runWithClipboardText(devaim, CLAUDE_API_KEY, async () => {
          await card.getByRole('button', { name: 'Paste key from clipboard' }).click();
          await card.getByText('API key', { exact: true }).waitFor();
        });
        await card.getByRole('switch', { name: 'Use Claude API' }).click();
        await card.getByText('Off', { exact: true }).waitFor();
        await card.getByText('API key', { exact: true }).waitFor();
        await expectEnabled(card.getByRole('button', { name: 'Get a key' }), false);
        await expectEnabled(card.getByRole('button', { name: 'Paste key from clipboard' }), false);
        await expectEnabled(card.getByRole('button', { name: 'Disconnect' }), true);
        if (!readSavedSettings(devaim).providerKeys?.anthropic) throw new Error('The Claude API key is no longer saved.');
        await capture('2-card-off', card);
      },
    },
    {
      name: 'The models of Claude API leave the model pickers, and the default model says it is off',
      steps: 'Click **New project**, type a title and press Enter. Then open **Settings → Language and agents**.',
      expected:
        'The panel of the agent is open. Its **Model** list no longer offers Claude Opus 5.5: the default model shows as `anthropic/claude-opus-5-5 (turned off)`, with "anthropic/claude-opus-5-5 is turned off. Pick another model, or turn Claude API back on in Settings." under it. The default model of **Language and agents** says the same.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const modelSelect = await openNewProjectModels(devaim);
        const dialog = devaim.page.getByRole('dialog');
        await modelSelect.locator('option', { hasText: GPT.name }).waitFor({ state: 'attached' });
        const models = await modelSelect.locator('option').allTextContents();
        const expectedModels = ['OpenCode default', `${OPUS.id} (turned off)`, GPT.name];
        if (models.join(', ') !== expectedModels.join(', ')) throw new Error(`The list offers ${models.join(', ')}.`);
        await dialog.getByText(TURNED_OFF_MESSAGE, { exact: true }).filter({ visible: true }).waitFor();
        await capture('3-model-list', dialog);
        await devaim.page.keyboard.press('Escape');
        await devaim.page.locator('dialog').waitFor({ state: 'detached' });
        await openSettingsSection(devaim, 'Language and agents');
        await devaim.page.locator('.settings-section:visible').getByText(TURNED_OFF_MESSAGE, { exact: true }).waitFor();
        await capture('3-default-model', devaim.page.locator('.settings-section:visible .field').filter({ hasText: 'Default model' }));
      },
    },
    {
      name: 'A project on a model turned off says so, and its agent waits for another model',
      steps: 'Quit and reopen devaim, then open **Team badges**. Click the model in its header, and pick **GPT-5**.',
      expected:
        'The model in the header has a warning icon. Its panel says "anthropic/claude-opus-5-5 is turned off. Pick another model, or turn Claude API back on in Settings.", and the **Agent** tab says that the agent could not start because the model is turned off. Once GPT-5 is picked, the icon and the message go, and the agent starts on `openai/gpt-5`, with `anthropic` denied in its config.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.restart();
        await findSidebarProject(devaim, BADGES_PROJECT.issue.title).click();
        const workspace = devaim.page.locator('.project-workspace:visible');
        const pillWithWarning = workspace.getByRole('button', { name: /^Agent: /, description: TURNED_OFF_MESSAGE });
        await pillWithWarning.waitFor();
        await workspace.getByRole('alert').getByText(`${OPUS.id} is turned off. Pick another model.`).waitFor();
        const models = await openProjectModels(workspace);
        await workspace.getByText(TURNED_OFF_MESSAGE, { exact: true }).filter({ visible: true }).waitFor();
        await capture('4-project-message', workspace);
        await models.selectOption(GPT.id);
        await waitForAgent(workspace);
        await sendToAgent(workspace, 'Describe the launch.');
        await expectLines(workspace, [`Model: ${GPT.id}#high`, 'Providers denied: anthropic']);
        if ((await pillWithWarning.count()) > 0) throw new Error('The header still says the model is off.');
        await capture('4-agent-started', workspace);
      },
    },
    {
      name: 'The reviews and the scheduled runs get the providers turned off too',
      steps:
        'Create a feature project from the issue #103 on GPT-5, then run **Functional review** in its **Review** tab. Add the task **Weekly cleanup** on GPT-5, open **Scheduled tasks**, click **Run now** on it, then **Log**.',
      expected: 'The agent, the review session and the run log all show `anthropic` among the providers denied in the config of OpenCode.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const modelSelect = await openNewProjectModels(devaim, FEATURE_ISSUE_TITLE);
        await modelSelect.locator('option', { hasText: GPT.name }).waitFor({ state: 'attached' });
        await modelSelect.selectOption(GPT.id);
        await chooseProjectType(devaim, { workTitle: FEATURE_ISSUE_TITLE, typeLabel: 'domain.projectTypes.feature.label' });
        await confirmNewProject(devaim);
        const agent = await waitForAgent(devaim.page.locator('.project-workspace:visible'));
        await sendToAgent(devaim.page.locator('.project-workspace:visible'), 'Describe the launch.');
        await expectLines(agent, ['Providers denied: anthropic']);
        await devaim.page.getByRole('tab', { name: 'Review' }).click();
        await devaim.page
          .locator('.review-row', { hasText: 'Functional review' })
          .getByRole('button', { name: /^Run(:|$)/ })
          .click();
        await expectLines(devaim.page.locator('.review-viewer .xterm'), ['Providers denied: anthropic']);
        await capture('5-review', devaim.page.locator('.review-viewer'));
        writeScheduledTasks(devaim, [MONDAY_RELEASE, WEEKLY_CLEANUP, FREE_MODEL_CHECK]);
        await openScheduledTasks(devaim);
        const log = await runTaskAndOpenLog(devaim, WEEKLY_CLEANUP.name);
        await log.getByText('Providers denied: anthropic').waitFor();
        await capture('5-scheduled-run', devaim.page.locator('main.workspace-host'));
      },
    },
    {
      name: 'A scheduled task on a model turned off says so, and its run fails with the reason',
      steps: 'In **Scheduled tasks**, read the **Monday release** task on Claude Opus 5.5, click **Run now**, then **Log**.',
      expected:
        'The task says "anthropic/claude-opus-5-5 is turned off. Pick another model, or turn Claude API back on in Settings.". The run does not start OpenCode: it shows as **Failed**, its log says that devaim did not run the task and why, and a notification says that the task failed.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const card = devaim.page.locator('article', { hasText: MONDAY_RELEASE.name });
        await card.getByText(TURNED_OFF_MESSAGE, { exact: true }).waitFor();
        const log = await runTaskAndOpenLog(devaim, MONDAY_RELEASE.name);
        await card.getByText('Failed', { exact: true }).waitFor();
        await log.getByText(`devaim did not run this task: ${OPUS.id} is turned off.`, { exact: false }).waitFor();
        if ((await log.getByText('Providers denied', { exact: false }).count()) > 0) throw new Error('OpenCode ran the task.');
        await capture('6-task-message', devaim.page.locator('main.workspace-host'));
        await devaim.page.getByRole('button', { name: /^Notifications/ }).click();
        await devaim.page
          .getByRole('dialog', { name: 'Notifications' })
          .getByText('Monday release failed. Open its log to see why.')
          .waitFor();
        await devaim.page.keyboard.press('Escape');
      },
    },
    {
      name: 'The free models stay off until they are turned on',
      steps:
        'In **Scheduled tasks**, read the task **Free model check** on Big Pickle, and the **Log** of the last **Weekly cleanup** run. In **Settings → Model providers**, turn **OpenCode free models** on. Open **Scheduled tasks** again, and run **Weekly cleanup** again.',
      expected:
        'While the free models are off, **Free model check** says that its model is one of the free models, which are turned off, and the run got `OPENCODE_DISABLE_FREE_MODELS=1`. Once on, the switch shows as a warning, the task no longer says so, and the next run lets OpenCode offer its free models.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openScheduledTasks(devaim);
        const freeModelTask = devaim.page.locator('article', { hasText: FREE_MODEL_CHECK.name });
        await freeModelTask.getByText(FREE_MODEL_MESSAGE, { exact: true }).waitFor();
        await capture('7-free-model-task', freeModelTask);
        const offLog = await runTaskAndOpenLog(devaim, WEEKLY_CLEANUP.name);
        await offLog.getByText('Free models: off').waitFor();
        await openModelProviders(devaim);
        const freeModels = devaim.page.getByRole('switch', { name: /^OpenCode free models/ });
        await freeModels.click();
        await devaim.page.waitForFunction((element) => (element as HTMLInputElement).checked, await freeModels.elementHandle());
        await devaim.page.locator('.settings-section:visible .switch-row.banner-inline').waitFor();
        await capture('7-free-models-on', devaim.page.locator('.settings-section:visible .switch-row').first());
        await openScheduledTasks(devaim);
        await freeModelTask.getByText(FREE_MODEL_MESSAGE, { exact: true }).waitFor({ state: 'detached' });
        const onLog = await runTaskAndOpenLog(devaim, WEEKLY_CLEANUP.name);
        await onLog.getByText('Free models: on').waitFor();
      },
    },
    {
      name: 'Turn Claude API back on: its models come back, with its key',
      steps:
        'In **Settings → Model providers**, turn **Use Claude API** on. In **New project**, type a title, press Enter and open the **Model** list. Open **Scheduled tasks**.',
      expected:
        'The card shows **API key** without **Off**, and its buttons are usable again. The **Model** list offers Claude Opus 5.5 again, and **Monday release** no longer says that its model is off.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openModelProviders(devaim);
        const card = findProviderCard(devaim.page, 'Claude API');
        await card.getByRole('switch', { name: 'Use Claude API' }).click();
        await card.getByText('Off', { exact: true }).waitFor({ state: 'detached' });
        await card.getByText('API key', { exact: true }).waitFor();
        await expectEnabled(card.getByRole('button', { name: 'Paste key from clipboard' }), true);
        await capture('8-card-on', card);
        const modelSelect = await openNewProjectModels(devaim);
        await modelSelect.locator('option', { hasText: OPUS.name }).waitFor({ state: 'attached' });
        await devaim.page.keyboard.press('Escape');
        await devaim.page.locator('dialog').waitFor({ state: 'detached' });
        await openScheduledTasks(devaim);
        const taskCard = devaim.page.locator('article', { hasText: MONDAY_RELEASE.name });
        await taskCard.getByRole('button', { name: 'Run now' }).waitFor();
        if (await taskCard.getByText(TURNED_OFF_MESSAGE, { exact: true }).isVisible())
          throw new Error('The task still says its model is off.');
      },
    },
    {
      name: 'The help and the changelog explain it, in English and French',
      steps: 'Open **Help → Settings**. Read the French help page and the changelog.',
      expected:
        'The help has **Turn a provider off**, with the switch, what happens to the models, the projects and the tasks, and the free models, and its French twin. The changelog has the line under **Added**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.locator('.sidebar').getByRole('button', { name: 'Help', exact: true }).click();
        await devaim.page.getByRole('navigation', { name: 'Help pages' }).getByRole('button', { name: 'Settings', exact: true }).click();
        const heading = devaim.page.getByRole('heading', { name: 'Turn a provider off' });
        await heading.scrollIntoViewIfNeeded();
        await capture('9-help');
        const frenchHelp = fs.readFileSync(path.join(ROOT_DIRECTORY, 'docs', 'help', 'fr', 'settings.md'), 'utf8');
        if (!frenchHelp.includes('### Désactiver un fournisseur'))
          throw new Error('The French help has no section on turning a provider off.');
        const unreleased = fs.readFileSync(path.join(ROOT_DIRECTORY, 'CHANGELOG.md'), 'utf8').split('## [0.')[0] ?? '';
        const added = unreleased.split('### Added')[1]?.split('### ')[0] ?? '';
        if (!added.includes('- A switch on each card of **Settings → Model providers**'))
          throw new Error('The changelog has no line on turning providers off under Added.');
      },
    },
  ],
};

async function openModelProviders(devaim: DevaimSession): Promise<void> {
  await openSettingsSection(devaim, 'Model providers');
  await findProviderCard(devaim.page, 'Claude API').getByRole('switch').waitFor();
}

async function openModelProvidersWithVertexOff(devaim: DevaimSession): Promise<void> {
  await openModelProviders(devaim);
  const vertexCard = devaim.page.getByRole('article', { name: 'Vertex AI', exact: true });
  await vertexCard.getByRole('switch', { name: 'Use Vertex AI' }).click();
  await vertexCard.getByText('Off', { exact: true }).waitFor();
}

async function openScheduledTasks(devaim: DevaimSession): Promise<void> {
  await devaim.page.locator('.sidebar').getByRole('button', { name: 'Scheduled tasks' }).click();
}

function findProviderCard(page: Page, label: string): Locator {
  return page.locator('.provider-card', { has: page.getByRole('heading', { name: label, exact: true }) });
}

async function runTaskAndOpenLog(devaim: DevaimSession, taskName: string): Promise<Locator> {
  const card = devaim.page.locator('article', { hasText: taskName });
  await card.getByRole('button', { name: 'Run now' }).click();
  await card.getByRole('button', { name: 'Run now' }).and(devaim.page.locator(':enabled')).waitFor();
  await card.getByRole('button', { name: 'Log' }).click();
  return devaim.page.getByLabel('Run log');
}

async function expectAllChecked(switches: Locator): Promise<void> {
  const states = await switches.evaluateAll((elements) => elements.map((element) => (element as HTMLInputElement).checked));
  if (states.length === 0 || states.includes(false)) throw new Error(`The switches are ${states.join(', ') || 'missing'}.`);
}

async function expectEnabled(button: Locator, isEnabled: boolean): Promise<void> {
  if ((await button.isEnabled()) !== isEnabled) throw new Error(`${await button.textContent()} is ${isEnabled ? 'dimmed' : 'usable'}.`);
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

function readSavedSettings(devaim: DevaimSession): { providerKeys?: Record<string, string> } {
  return JSON.parse(fs.readFileSync(path.join(devaim.rootPath, 'user-data', 'settings.json'), 'utf8')) as {
    providerKeys?: Record<string, string>;
  };
}

function writeScheduledTasks(devaim: DevaimSession, tasks: unknown[]): void {
  fs.writeFileSync(path.join(devaim.rootPath, 'user-data', 'scheduled-tasks.json'), JSON.stringify(tasks));
}
