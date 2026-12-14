const latestCalls = new WeakMap<object, symbol>();

export function trackLatestCall(owner: object): () => boolean {
  const call = Symbol('call');
  latestCalls.set(owner, call);
  return () => latestCalls.get(owner) === call;
}
