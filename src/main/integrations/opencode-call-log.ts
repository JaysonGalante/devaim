// Logs the name and the duration of each call that devaim makes to OpenCode, at the debug level. It never logs what a call
// sends, gets or fails with, which can hold a key.
export function logOpencodeCalls<Gateway extends object>(gateway: Gateway): Gateway {
  return new Proxy(gateway, {
    get(target, name) {
      const member: unknown = Reflect.get(target, name);
      if (typeof member !== 'function') return member;
      return (...args: unknown[]) => {
        const startedAt = performance.now();
        const result: unknown = Reflect.apply(member, target, args);
        if (result instanceof Promise) logEnd(String(name), startedAt, result);
        return result;
      };
    },
  });
}

function logEnd(name: string, startedAt: number, call: Promise<unknown>): void {
  const log = (outcome: string) => console.debug(`OpenCode ${name}: ${outcome} ${Math.round(performance.now() - startedAt)} ms`);
  call.then(
    () => log('done in'),
    () => log('failed after'),
  );
}
