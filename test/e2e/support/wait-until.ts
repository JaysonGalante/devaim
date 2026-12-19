// Waits until isDone() holds, checking every 100 ms, for at most timeoutMs, for what the main process writes to a file
// or holds. It does not fail when the time is up: the assertion that follows says what is missing.
export async function waitUntil(isDone: () => boolean | Promise<boolean>, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await isDone()) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
}
