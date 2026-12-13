import { after, describe, it } from 'node:test';
import { launchDevaim } from './support/launch-devaim.ts';

describe('app language', () => {
  it('shows the interface and the help in French', async () => {
    const devaim = await launchDevaim({ language: 'fr' });
    after(() => devaim.close());

    await devaim.page.getByRole('button', { name: 'Aide' }).click();

    await devaim.page.getByRole('heading', { name: 'Bien démarrer' }).first().waitFor();
    await devaim.page.getByRole('button', { name: 'Nouveau projet' }).first().waitFor();
  });
});
