export interface OpencodeDatabaseGate {
  startServer<Started>(start: () => Promise<Started>): Promise<Started>;
  waitForSetUp(setUp: () => Promise<unknown>): Promise<void>;
}

export function createOpencodeDatabaseGate(): OpencodeDatabaseGate {
  let isSetUp = false;
  let settingUp: Promise<void> | null = null;

  const startServer = async <Started>(start: () => Promise<Started>): Promise<Started> => {
    if (isSetUp) return start();
    if (settingUp) {
      await settingUp;
      return start();
    }
    const started = start();
    settingUp = started.then(
      () => {
        isSetUp = true;
      },
      () => {
        settingUp = null;
      },
    );
    return started;
  };

  return {
    startServer,
    async waitForSetUp(setUp) {
      if (isSetUp) return;
      await (settingUp ?? setUp().catch(() => {}));
    },
  };
}
