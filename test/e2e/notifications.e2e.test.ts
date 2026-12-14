import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';

const BUG_ISSUE = { number: 101, title: 'CSV invite ignores the new users limit' };

describe('notifications', () => {
  it('lists the investigation that the agent marked as done, and opens its project', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
    await leaveProject(devaim);
    const { worktreePath } = devaim.fetchProject(BUG_ISSUE.number);

    fs.writeFileSync(path.join(worktreePath, '.devaim', 'investigation-status.json'), JSON.stringify({ status: 'done', confidence: 85 }));

    await devaim.page.getByRole('button', { name: 'Notifications (unread: 1)' }).click();
    await devaim.page.getByRole('button', { name: /^Unread: Investigation done/ }).click();
    await devaim.page.getByRole('tab', { name: 'Dashboard' }).waitFor();
  });
});

async function leaveProject(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
}
