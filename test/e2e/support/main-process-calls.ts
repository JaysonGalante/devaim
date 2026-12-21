import type { ElectronApplication } from 'playwright';
import type { InvokeApi } from '#shared/contract';

// Counts the calls of the window to a method of the main process from now on, such as the reads of the accounts each
// time Settings → Accounts shows, and returns the function that reads the count. The handler of the method, under its
// name in the contract, is wrapped where ipcMain keeps it.
export async function countMainProcessCalls(app: ElectronApplication, method: keyof InvokeApi): Promise<() => Promise<number>> {
  await app.evaluate(({ ipcMain }, name) => {
    type InvokeHandler = (...parameters: unknown[]) => unknown;
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, InvokeHandler> })._invokeHandlers;
    const call = handlers.get(name);
    if (!call) throw new Error(`No ${name} handler in the main process.`);
    const counts = ((globalThis as unknown as { mainProcessCalls?: Map<string, number> }).mainProcessCalls ??= new Map());
    counts.set(name, 0);
    handlers.set(name, (...parameters) => {
      counts.set(name, (counts.get(name) ?? 0) + 1);
      return call(...parameters);
    });
  }, method);
  return () =>
    app.evaluate((_, name) => (globalThis as unknown as { mainProcessCalls: Map<string, number> }).mainProcessCalls.get(name) ?? 0, method);
}

// Gives the next calls of the window to a method of the main process the answers given, in turn, then lets the calls
// through, such as a read that fails once, then works. An answer is a value, or the message of an error, which the
// window shows as it is.
export async function answerMainProcessCalls(
  app: ElectronApplication,
  method: keyof InvokeApi,
  answers: ReadonlyArray<{ value: unknown } | { error: string }>,
): Promise<void> {
  await app.evaluate(
    ({ ipcMain }, { name, queued }) => {
      type InvokeHandler = (...parameters: unknown[]) => unknown;
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, InvokeHandler> })._invokeHandlers;
      const call = handlers.get(name);
      if (!call) throw new Error(`No ${name} handler in the main process.`);
      const left = [...queued];
      handlers.set(name, async (...parameters) => {
        const answer = left.shift();
        if (!answer) return call(...parameters);
        if ('error' in answer) throw new Error(answer.error);
        return answer.value;
      });
    },
    { name: method, queued: answers },
  );
}

// Holds the calls of the window to a method of the main process from now on, until the returned function lets them
// through, such as to see what a screen shows while it reads.
export async function holdMainProcessCalls(app: ElectronApplication, method: keyof InvokeApi): Promise<() => Promise<void>> {
  await app.evaluate(({ ipcMain }, name) => {
    type InvokeHandler = (...parameters: unknown[]) => unknown;
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, InvokeHandler> })._invokeHandlers;
    const call = handlers.get(name);
    if (!call) throw new Error(`No ${name} handler in the main process.`);
    const held = new Promise<void>((resolve) => {
      ((globalThis as unknown as { heldMainProcessCalls?: Map<string, () => void> }).heldMainProcessCalls ??= new Map()).set(name, resolve);
    });
    handlers.set(name, async (...parameters) => {
      await held;
      return call(...parameters);
    });
  }, method);
  return () =>
    app.evaluate((_, name) => {
      (globalThis as unknown as { heldMainProcessCalls: Map<string, () => void> }).heldMainProcessCalls.get(name)?.();
    }, method);
}
