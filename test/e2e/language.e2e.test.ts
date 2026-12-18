import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { launchDevaim } from './support/launch-devaim.ts';

describe('app language', () => {
  it('shows the interface and the help in French', async () => {
    const devaim = await launchDevaim({ language: 'fr' });
    after(() => devaim.close());

    await devaim.page.getByRole('button', { name: 'Aide' }).click();

    await devaim.page.getByRole('heading', { name: 'Bien démarrer' }).first().waitFor();
    await devaim.page.getByRole('button', { name: 'Nouveau projet' }).first().waitFor();
    const page = await devaim.page.evaluate(() => ({
      lang: document.documentElement.lang,
      platform: document.documentElement.dataset.platform,
    }));
    assert.deepEqual(page, { lang: 'fr', platform: process.platform });
  });
});
