import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { launchDevaim } from './support/launch-devaim.ts';
import { openSettingsSection } from './support/settings-steps.ts';

describe('local models', () => {
  it('cancels the download of a model with a click, even after a second Download', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Local models');
    await devaim.page.getByLabel('Model to download').fill('demo-slow-model');
    const download = devaim.page.getByRole('button', { name: 'Download', exact: true });
    await download.click();
    const downloadRow = devaim.page.locator('.download-row', { hasText: 'demo-slow-model' });
    await downloadRow.getByText(/pulling layer · \d+%/).waitFor();
    await download.click();
    await devaim.page.getByRole('alert').getByText('demo-slow-model is already downloading.').waitFor();

    await downloadRow.getByRole('button', { name: 'Cancel the download of demo-slow-model' }).click();

    await downloadRow.waitFor({ state: 'detached' });
    await devaim.page.getByRole('status').getByText('The download of demo-slow-model is cancelled.').waitFor();
    const focusedId = await devaim.page.evaluate(() => document.activeElement?.id);
    assert.equal(focusedId, 'ollama-model');
  });
});
