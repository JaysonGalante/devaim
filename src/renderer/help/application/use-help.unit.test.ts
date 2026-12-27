import { describe, expect, it } from 'vitest';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useHelp } from './use-help.ts';

describe('useHelp', () => {
  it('gives the language of the window, and the address of an image from the pages in that language', async () => {
    const app = createScreenApp({ language: 'fr' });

    const help = await app.mountComposable(useHelp);

    expect({ language: help.language, image: help.resolveImageUrl('window.png') }).toEqual({
      language: 'fr',
      image: 'http://localhost:3000/docs/help/fr/window.png',
    });
  });

  it('opens a web address in the browser', async () => {
    const devaim = createFakeDevaim({ openExternal: () => Promise.resolve() });
    const help = await createScreenApp({ devaim }).mountComposable(useHelp);

    help.openLink('https://example.com/releases');

    expect(devaim.openExternal.mock.calls).toEqual([['https://example.com/releases']]);
  });

  it('opens the folder of the log', async () => {
    const devaim = createFakeDevaim({ openLogFolder: () => Promise.resolve() });
    const help = await createScreenApp({ devaim }).mountComposable(useHelp);

    help.openLogFolder();

    expect(devaim.openLogFolder.mock.calls).toEqual([[]]);
  });
});
