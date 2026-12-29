import type { Locator } from 'playwright';
import { waitUntil } from './wait-until.ts';

// The width of a picture once it is loaded, or 0 after 10 s. devaim loads the pictures of a page again a little after the page shows, and
// decode() fails at that moment.
export async function readImageWidth(image: Locator): Promise<number> {
  let width = 0;
  await waitUntil(async () => {
    width = await image.evaluate((element: HTMLImageElement) => (element.complete ? element.naturalWidth : 0));
    return width > 0;
  });
  return width;
}
