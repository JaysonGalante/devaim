import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { launchDevaim } from './support/launch-devaim.ts';

describe('model providers', () => {
  it('connects Vertex AI with the Google sign-in, without any key', async () => {
    const devaim = await launchDevaim({ settings: { vertexProjectId: 'acme-ai-platform' } });
    after(() => devaim.close());
    await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
    await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Model providers' }).click();

    await devaim.page.getByRole('button', { name: 'Sign in with Google' }).click();

    await devaim.page.getByText('Connected', { exact: true }).waitFor();
  });

  it('opens the terminal of the Google sign-in under the Vertex AI card, above the Claude subscription', async () => {
    const devaim = await launchDevaim({ settings: { vertexProjectId: 'acme-ai-platform' } });
    after(() => devaim.close());
    await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
    await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Model providers' }).click();

    await devaim.page.getByRole('button', { name: 'Sign in with Google' }).click();

    const terminal = devaim.page.locator('.inline-terminal-block', { hasText: 'Your browser has been opened' });
    await terminal.waitFor();
    const claudeCard = devaim.page.locator('article.card', { has: devaim.page.getByRole('heading', { name: 'Claude subscription' }) });
    const [terminalBox, claudeCardBox] = await Promise.all([terminal.boundingBox(), claudeCard.boundingBox()]);
    assert.equal((terminalBox?.y ?? Infinity) < (claudeCardBox?.y ?? 0), true);
  });

  it('keeps the provider cards and says why when OpenCode cannot list its sign-ins', async () => {
    const devaim = await launchDevaim({ environment: { DEVAIM_OPENCODE_BIN: '/nonexistent/opencode' } });
    after(() => devaim.close());
    await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();

    await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Model providers' }).click();

    await devaim.page
      .getByRole('status')
      .getByText(/^OpenCode did not list its sign-ins/)
      .waitFor();
    await devaim.page
      .locator('.provider-card', { has: devaim.page.getByRole('heading', { name: 'Claude API', exact: true }) })
      .getByRole('button', { name: 'Paste key from clipboard' })
      .waitFor();
  });
});
