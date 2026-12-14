import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';
import { addCoreSkillInSettings, openSettingsSection } from './support/settings-steps.ts';

const BUG_ISSUE = { number: 101, title: 'CSV invite ignores the new users limit' };

describe('core skills', () => {
  it('syncs a bug skill from GitHub and lists it in the brief of a new bug investigation', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Skills');

    await addCoreSkillInSettings(devaim, 'Bug investigation', {
      name: 'bug-triage',
      source: 'github',
      repo: 'acme/skills',
      folder: 'skills/bug-triage',
    });

    const triageRow = devaim.page
      .getByRole('list', { name: 'Skills of Bug investigation' })
      .getByRole('listitem')
      .filter({ hasText: 'bug-triage' });
    await triageRow.getByText('Commit 0a1b2c3, checked just now').waitFor();
    await triageRow.getByText('Found', { exact: true }).waitFor();
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
    const { worktreePath } = devaim.fetchProject(BUG_ISSUE.number);
    const brief = fs.readFileSync(path.join(worktreePath, '.devaim', 'brief.md'), 'utf8');
    assert.match(brief, /- `investigate-bug`: `.*\/\.claude\/skills\/investigate-bug\/SKILL\.md`/);
    assert.match(brief, /- `bug-triage`: `.*\/skills\/bug-bug-triage\/SKILL\.md`/);
  });
});
