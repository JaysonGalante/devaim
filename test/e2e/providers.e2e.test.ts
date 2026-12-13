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
});
