import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import type { ElectronApplication } from 'playwright';
import { type DevaimSession, launchDevaim } from './launch-devaim.ts';
import { isProcessAlive, listProcessTree } from './process-tree.ts';
import { createProjectFromAssignedIssue, startNewProject } from './project-steps.ts';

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

async function startAgentAndHangupProofShell(devaim: DevaimSession): Promise<void> {
  const { page } = devaim;
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: 'Bulk unlock of path steps', typeLabel: 'Feature implementation' });
  await page.locator('.agent-tab .xterm').getByText('Looking at the code paths that send the invitations…').waitFor();
  await page.getByRole('tab', { name: 'Shell' }).click();
  const shellRows = page.getByRole('tabpanel').locator('.xterm-rows');
  await shellRows.getByText(/\S/).first().waitFor();
  await page.keyboard.type("trap '' HUP; printf 'hangup %s\\n' ignored; sleep 60");
  await page.keyboard.press('Enter');
  await shellRows.getByText(/^hangup ignored\s*$/).waitFor();
}

async function preventQuit(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ app: electronApp }) => {
    electronApp.on('will-quit', (event) => event.preventDefault());
  });
}
