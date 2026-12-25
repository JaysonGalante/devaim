// Runs the read of a key, or joins the one that runs. A read calls markSent once it asks for the data. The next call then
// starts a read of its own, so that no call gets an answer older than itself.
export type ShareRead = <Result>(key: string, read: (markSent: () => void) => Promise<Result>) => Promise<Result>;

export function createSharedReads(): ShareRead {
  const joinable = new Map<string, Promise<unknown>>();

  return <Result>(key: string, read: (markSent: () => void) => Promise<Result>) => {
    const joined = joinable.get(key);
    if (joined) return joined as Promise<Result>;
    let isJoinable = true;
    const close = () => {
      if (isJoinable) joinable.delete(key);
      isJoinable = false;
    };
    const reading = read(close).finally(close);
    if (isJoinable) joinable.set(key, reading);
    return reading;
  };
}
