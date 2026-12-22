import { describe, expect, it } from 'vitest';
import { resolveHelpImageUrl } from './help-pages.ts';

describe('resolveHelpImageUrl', () => {
  it.each([
    {
      label: 'the installed app, whose window is two folders deep',
      windowUrl: 'file:///opt/devaim/resources/app.asar/out/renderer/index.html#/',
      url: 'file:///opt/devaim/resources/app.asar/docs/help/images/fr/welcome.png',
    },
    {
      label: 'development, whose window is at the root of the server',
      windowUrl: 'http://localhost:5173/',
      url: 'http://localhost:5173/docs/help/images/fr/welcome.png',
    },
  ])('finds the image of a page in $label', ({ windowUrl, url }) => {
    const imageUrl = resolveHelpImageUrl('../images/fr/welcome.png', 'fr', windowUrl);

    expect(imageUrl).toBe(url);
  });

  it('reads the source from the folder of the language, as the Markdown of the page does', () => {
    const imageUrl = resolveHelpImageUrl('window.png', 'fr', 'http://localhost:5173/');

    expect(imageUrl).toBe('http://localhost:5173/docs/help/fr/window.png');
  });
});
