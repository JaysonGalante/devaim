import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { openSettingsSection } from '#e2e-support/settings-steps.ts';
import type { ReviewScenario } from '../review-kit.ts';

export const scenario: ReviewScenario = {
  issue: 22,
  title: 'The download of an Ollama model cannot be cancelled',
  setup: [
    'devaim starts on demo data, with a fake Ollama server: a model whose name holds `slow` takes 10 seconds to download, the others a moment.',
  ],
  notes: [],
  launch: {},
  accessibility: { label: 'Settings → Local models, during a download', open: openLocalModels, selector: '.settings-section' },
  cases: [
    {
      name: 'Cancel stops a download with the mouse',
      steps: 'In **Settings → Local models**, download `demo-slow-model`, wait for its progress, then click **Cancel**.',
      expected:
        'The row leaves the list at once, with no error. A screen reader hears that the download is cancelled, and the focus goes back to the field.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openLocalModels(devaim);
        await startDownload(devaim, 'demo-slow-model');
        const row = devaim.page.locator('.download-row', { hasText: 'demo-slow-model' });
        await row.getByText(/pulling layer · \d+%/).waitFor();
        await capture('1-download-in-progress', devaim.page.locator('.download-row'));
        await row.getByRole('button', { name: 'Cancel the download of demo-slow-model' }).click();
        await row.waitFor({ state: 'detached' });
        await devaim.page.getByRole('status').getByText('The download of demo-slow-model is cancelled.').waitFor();
        if (await devaim.page.locator('.form-error:not([hidden])').count()) throw new Error('An error shows after the cancel.');
        const field = devaim.page.getByLabel('Model to download', { exact: true });
        if (!(await field.evaluate((input) => input === document.activeElement))) throw new Error('The focus left the field.');
      },
    },
    {
      name: 'Cancel stops a download with the keyboard',
      steps: 'Download `demo-slow-model` again, press Tab until **Cancel**, then Enter.',
      expected: 'The download stops the same way.',
      isIssueTest: true,
      async run({ devaim }) {
        await startDownload(devaim, 'demo-slow-model');
        const row = devaim.page.locator('.download-row', { hasText: 'demo-slow-model' });
        await row.getByText(/pulling layer · \d+%/).waitFor();
        for (let press = 0; press < 10; press += 1) {
          await devaim.page.keyboard.press('Tab');
          const label = await devaim.page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
          if (label === 'Cancel the download of demo-slow-model') break;
        }
        await devaim.page.keyboard.press('Enter');
        await row.waitFor({ state: 'detached' });
      },
    },
    {
      name: 'A second Download keeps the running download',
      steps: 'Download `demo-slow-model`, then press **Download** again for the same model.',
      expected:
        'An error says the model is already downloading, the focus moves to its **Cancel**, and the row keeps its progress. **Cancel** still stops it.',
      isIssueTest: true,
      async run({ devaim }) {
        await startDownload(devaim, 'demo-slow-model');
        const row = devaim.page.locator('.download-row', { hasText: 'demo-slow-model' });
        await row.getByText(/pulling layer · \d+%/).waitFor();
        await devaim.page.getByRole('button', { name: 'Download', exact: true }).click();
        await devaim.page.getByRole('alert').getByText('demo-slow-model is already downloading.').waitFor();
        const focusedLabel = await devaim.page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
        if (focusedLabel !== 'Cancel the download of demo-slow-model') throw new Error(`The focus went to ${focusedLabel}.`);
        await devaim.page.keyboard.press('Enter');
        await row.waitFor({ state: 'detached' });
      },
    },
    {
      name: 'A download that ends stays in the list as downloaded',
      steps: 'Download `demo-model`.',
      expected: 'The row shows **downloaded** at 100%, without **Cancel**.',
      async run({ devaim }) {
        await startDownload(devaim, 'demo-model');
        const row = devaim.page.locator('.download-row', { hasText: 'demo-model' });
        await row.getByText('downloaded · 100%').waitFor();
        if (await row.getByRole('button', { name: /Cancel/ }).count()) throw new Error('A finished download still offers Cancel.');
      },
    },
  ],
};

async function openLocalModels(devaim: DevaimSession): Promise<void> {
  await openSettingsSection(devaim, 'Local models');
  await devaim.page.getByLabel('Model to download').waitFor();
}

async function startDownload(devaim: DevaimSession, name: string): Promise<void> {
  await devaim.page.getByLabel('Model to download').fill(name);
  await devaim.page.getByRole('button', { name: 'Download', exact: true }).click();
}
