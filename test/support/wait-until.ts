import { setTimeout } from 'node:timers/promises';

const TIMEOUT_MS = 20_000;
const CHECK_INTERVAL_MS = 20;

// Waits until isTrue() holds. It fails after a while: a loop without an end would keep the test file alive after its test
// timed out.
export async function waitUntil(what: string, isTrue: () => boolean): Promise<void> {
  const deadline = Date.now() + TIMEOUT_MS;
  while (!isTrue()) {
    if (Date.now() > deadline) throw new Error(`Timed out before ${what}.`);
    await setTimeout(CHECK_INTERVAL_MS);
  }
}
