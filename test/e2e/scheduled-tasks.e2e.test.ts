import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import type { InvokeApi } from '#shared/contract';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { isProcessAlive, listProcessTree } from './support/process-tree.ts';

const RUN_OUTPUT = 'OpenCode test double ran';
const LOG_POLL_MS = 100;

describe('scheduled tasks', () => {
  it('quits in time during a run, ends the run with every program it started, and shows it as stopped', async () => {
    const task = generateScheduledTask({ name: 'Monday release', isEnabled: false });
    const devaim = await launchDevaim({
      userDataFiles: { 'scheduled-tasks.json': [task] },
      environment: { DEVAIM_FAKE_OPENCODE_RUN_HANGS: '1' },
    });
    after(() => devaim.close());
    await startRun(devaim, task.id);
    const appProcessIds = listProcessTree(devaim.app.process());
    after(() => killSurvivors(appProcessIds));

    const { hasQuitInTime } = await devaim.restart();

    const survivingProcessIds = appProcessIds.filter(isProcessAlive);
    const lastRun = await readLastRun(devaim);
    assert.deepEqual(
      { hasQuitInTime, survivingProcessIds, lastLogLine: await readLastLogLine(devaim) },
      { hasQuitInTime: true, survivingProcessIds: [], lastLogLine: 'Stopped because devaim quit.' },
    );
    assert.match(lastRun, /^Stopped\b/);
  });
});

async function startRun(devaim: DevaimSession, taskId: string): Promise<void> {
  await openScheduledTasks(devaim);
  await devaim.page.getByRole('button', { name: 'Run now' }).click();
  await devaim.page.waitForFunction(
    async ([id, output]) => ((await (window as unknown as { devaim: InvokeApi }).devaim.readTaskLog(id)) ?? '').includes(output),
    [taskId, RUN_OUTPUT] as const,
    { polling: LOG_POLL_MS },
  );
}

function killSurvivors(processIds: number[]): void {
  for (const processId of processIds.filter(isProcessAlive)) process.kill(processId, 'SIGKILL');
}

async function readLastRun(devaim: DevaimSession): Promise<string> {
  await openScheduledTasks(devaim);
  const lastRunTerm = devaim.page
    .getByRole('article')
    .getByRole('term')
    .filter({ hasText: /^Last run$/ });
  // ARIA does not let a definition be named: it belongs to the term right before it in the description list.
  return (await lastRunTerm.evaluate((term) => term.nextElementSibling?.textContent)) ?? '';
}

async function readLastLogLine(devaim: DevaimSession): Promise<string | undefined> {
  await devaim.page.getByRole('article').getByRole('button', { name: 'Log' }).click();
  const logView = devaim.page.getByLabel('Run log', { exact: true });
  await logView.waitFor();
  return (await logView.textContent())?.trimEnd().split('\n').at(-1);
}

async function openScheduledTasks({ page }: DevaimSession): Promise<void> {
  await page.getByRole('complementary').getByRole('button', { name: 'Scheduled tasks', exact: true }).click();
  await page.getByRole('article').waitFor();
}
