import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import { type DevaimSession, answerNextConfirmation } from '#e2e-support/launch-devaim.ts';
import { createProjectFromAssignedIssue, sendToAgent, startNewProject, waitForAgent } from '#e2e-support/project-steps.ts';
import type { ReviewScenario } from '../review-kit.ts';

const CLAUDE_KEY = 'sk-ant-api03-functional-review-0123456789';
const ENVIRONMENT_DOUBLE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'doubles', 'opencode-environment');

export const scenario: ReviewScenario = {
  issue: 3,
  title: 'Connect the model providers without copying keys',
  setup: [
    'devaim starts on demo data, with no provider connected.',
    'The agent is a test double that prints the Vertex project and whether each key arrived, never the key itself.',
    'The clipboard is saved before the key cases and restored after them.',
    'The OpenRouter page is replaced by a direct request to the local fake of OpenRouter, which sends the sign-in back.',
  ],
  notes: [],
  launch: { environment: { DEVAIM_OPENCODE_BIN: ENVIRONMENT_DOUBLE } },
  accessibility: { label: 'Settings → Model providers', open: openModelProviders, selector: '.settings-section' },
  cases: [
    {
      name: 'Vertex AI comes first, marked as recommended',
      steps: 'Open **Settings → Model providers**.',
      expected: 'The Vertex AI card is first, with the **Recommended** pill and three steps.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openModelProviders(devaim);
        await devaim.page.locator('.setup-step').nth(2).waitFor();
        const firstCardTitle = await devaim.page.locator('.settings-section:visible .card .card-title').first().innerText();
        if (firstCardTitle !== 'Vertex AI') throw new Error(`The first card is ${firstCardTitle}.`);
        await devaim.page.getByText('Recommended', { exact: true }).waitFor();
        await capture('1-vertex-before-sign-in', devaim.page.locator('.settings-section:visible .card').first());
      },
    },
    {
      name: 'Sign in with Google, without a key',
      steps: 'Click **Sign in with Google**.',
      expected: 'The Google sign-in runs in the terminal, then the sign-in step is checked.',
      isIssueTest: true,
      async run({ devaim }) {
        await devaim.page.getByRole('button', { name: 'Sign in with Google' }).click();
        await devaim.page.getByRole('button', { name: 'Sign in again' }).waitFor();
        await waitForCount(devaim.page, '.setup-step.is-done', 2);
      },
    },
    {
      name: 'Choose the Vertex project',
      steps: 'Enter `acme-ai-platform` in **Project ID**, keep the region `global`, click **Save**.',
      expected: 'The card shows **Connected** and the three steps are checked.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByLabel('Project ID').fill('acme-ai-platform');
        await devaim.page.getByRole('button', { name: 'Save the Vertex AI project', exact: true }).click();
        await devaim.page.getByText('Connected', { exact: true }).filter({ visible: true }).waitFor();
        await waitForCount(devaim.page, '.setup-step.is-done', 3);
        await capture('2-vertex-connected', devaim.page.locator('.settings-section:visible .card').first());
      },
    },
    {
      name: 'Paste a Claude API key from the clipboard',
      steps: 'Copy a key, then click **Paste key from clipboard** on the Claude API card.',
      expected: 'The card shows **API key**. The key appears nowhere in the window.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await runWithClipboardText(devaim, CLAUDE_KEY, async () => {
          await findProviderCard(devaim.page, 'Claude API').getByRole('button', { name: 'Paste key from clipboard' }).click();
          await findProviderCard(devaim.page, 'Claude API').getByText('API key', { exact: true }).waitFor();
        });
        const pageText = await devaim.page.locator('body').innerText();
        if (pageText.includes(CLAUDE_KEY)) throw new Error('The key is shown in the window.');
        await capture('3-claude-key-saved', findProviderCard(devaim.page, 'Claude API'));
      },
    },
    {
      name: 'Refuse a clipboard that holds no key',
      steps: 'Copy a sentence, then click **Paste key from clipboard** on the Gemini API card.',
      expected: 'An error says the clipboard does not hold an API key. Nothing is saved.',
      async run({ devaim }) {
        await runWithClipboardText(devaim, 'meeting notes from Monday', async () => {
          await findProviderCard(devaim.page, 'Gemini API').getByRole('button', { name: 'Paste key from clipboard' }).click();
          await devaim.page.getByText('The clipboard does not hold an API key. Copy the key, then try again.').waitFor();
        });
        await findProviderCard(devaim.page, 'Gemini API').getByText('Not connected', { exact: true }).waitFor();
      },
    },
    {
      name: 'Sign in to OpenRouter in the browser',
      steps: 'Click **Sign in with OpenRouter** and approve.',
      expected: 'devaim receives the key and the OpenRouter card shows **API key**.',
      isIssueTest: true,
      async run({ devaim }) {
        await devaim.app.evaluate(({ shell }) => {
          shell.openExternal = async (url: string) => {
            await fetch(url);
          };
        });
        await findProviderCard(devaim.page, 'OpenRouter').getByRole('button', { name: 'Sign in with OpenRouter' }).click();
        await findProviderCard(devaim.page, 'OpenRouter').getByText('API key', { exact: true }).waitFor();
      },
    },
    {
      name: 'The agent receives the Vertex project and the keys',
      steps: 'Create a bug investigation from the issue #101, then ask its agent to describe its launch.',
      expected: 'The agent gets `acme-ai-platform` in `global`, the Claude API key and the OpenRouter key.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, {
          issueTitle: 'CSV import ignores the row limit',
          typeLabel: 'domain.projectTypes.bug.label',
        });
        const agent = await waitForAgent(devaim.page);
        await sendToAgent(devaim.page, 'Describe the launch.');
        await agent.getByText('Vertex project: acme-ai-platform, region: global').waitFor();
        await agent.getByText('Claude API key: received').waitFor();
        await agent.getByText('OpenRouter key: received').waitFor();
        await capture('4-agent-receives-credentials', agent);
      },
    },
    {
      name: 'Disconnect the Claude API key',
      steps: 'In **Model providers**, click **Disconnect** on the Claude API card and confirm.',
      expected: 'The card shows **Not connected** and the key is deleted.',
      async run({ devaim }) {
        await openModelProviders(devaim);
        await answerNextConfirmation(devaim.app, true);
        await findProviderCard(devaim.page, 'Claude API').getByRole('button', { name: 'Disconnect' }).click();
        await findProviderCard(devaim.page, 'Claude API').getByText('Not connected', { exact: true }).waitFor();
      },
    },
    {
      name: 'The Claude API card has no Claude account sign-in',
      steps: 'Read the Claude API card.',
      expected: 'It points existing Claude Code logins to Claude Code (via OpenCode), and only offers a key.',
      isIssueTest: true,
      async run({ devaim }) {
        const card = findProviderCard(devaim.page, 'Claude API');
        await card
          .getByText(
            'Pay as you go with an API key. To use an existing Claude Code login through OpenCode, use Claude Code (via OpenCode) instead.',
          )
          .waitFor();
        if ((await card.getByRole('button', { name: /^Sign in/ }).count()) > 0) throw new Error('The Claude API card offers a sign-in.');
      },
    },
  ],
};

async function openModelProviders(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
  await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Model providers' }).click();
  await devaim.page.locator('.provider-card').first().waitFor();
}

function findProviderCard(page: Page, label: string) {
  return page.locator('.provider-card', { has: page.getByRole('heading', { name: label, exact: true }) });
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

async function waitForCount(page: Page, selector: string, count: number): Promise<void> {
  await page.waitForFunction(({ target, expected }) => document.querySelectorAll(target).length === expected, {
    target: selector,
    expected: count,
  });
}
