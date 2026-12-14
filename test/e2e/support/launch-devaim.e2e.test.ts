import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import type { ElectronApplication } from 'playwright';
import { launchDevaim } from './launch-devaim.ts';
import { isProcessAlive, listProcessTree } from './process-tree.ts';
import { startAgentAndHangupProofShell } from './project-steps.ts';

const QUICK_CLOSE_TIMEOUT_MS = 500;

describe('closing devaim in a test', () => {
  it('ends every process of the app, terminals included, when the app does not quit in time', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startAgentAndHangupProofShell(devaim);
    await preventQuit(devaim.app);
    const appProcessIds = listProcessTree(devaim.app.process());

    const { hasQuitInTime } = await devaim.close({ timeoutMs: QUICK_CLOSE_TIMEOUT_MS });

    assert.deepEqual(
      { hasQuitInTime, survivingProcessIds: appProcessIds.filter(isProcessAlive) },
      { hasQuitInTime: false, survivingProcessIds: [] },
    );
  });
});

async function preventQuit(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ app: electronApp }) => {
    electronApp.on('will-quit', (event) => event.preventDefault());
  });
}
