import type { Page } from 'playwright';

const TIMEOUT_MS = 10_000;

// Does what writes a file of a .devaim folder, then waits until the window has the file. The main process sends it a little after the
// write, and it takes the place of what shows, such as the error of a read.
export async function waitForDevaimFile(page: Page, fileName: string, write: () => unknown): Promise<void> {
  const arrival = await page.evaluateHandle((name) => {
    const { promise, resolve } = Promise.withResolvers<void>();
    window.devaim.onDevaimFileChanged((change) => {
      if (change.fileName === name) resolve();
    });
    return { promise };
  }, fileName);
  await write();
  const hasArrived = await arrival.evaluate(
    ({ promise }, timeoutMs) =>
      Promise.race([promise.then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), timeoutMs))]),
    TIMEOUT_MS,
  );
  if (!hasArrived) throw new Error(`The window did not get ${fileName} within ${String(TIMEOUT_MS / 1000)} seconds.`);
}
