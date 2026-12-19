import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';
import { addCoreSkillInSettings, openSettingsSection } from './support/settings-steps.ts';

const BUG_ISSUE = { number: 101, title: 'CSV invite ignores the new users limit' };
const repositorySource = (name: string) => `The project's repository: .claude/skills/${name}, or else the copy that comes with devaim`;
// Run against the packaged app too, this also checks that it ships a copy of every built-in skill.
const BUILT_IN_SKILL_ROWS = [
  { type: 'Bug investigation', name: 'investigation-fundamentals', source: 'Comes with devaim' },
  { type: 'Bug investigation', name: 'investigate-bug', source: repositorySource('investigate-bug') },
  { type: 'DRI project', name: 'dri-fundamentals', source: 'Comes with devaim' },
  { type: 'Feature implementation', name: 'feature-fundamentals', source: 'Comes with devaim' },
  { type: 'Feature implementation', name: 'functional-review', source: repositorySource('functional-review') },
  { type: 'Feature implementation', name: 'accessibility-check', source: repositorySource('accessibility-check') },
  { type: 'Feature implementation', name: 'fresh-review', source: 'Comes with devaim' },
  { type: 'Feature implementation', name: 'ui-regression-hunt', source: repositorySource('ui-regression-hunt') },
];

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
    assert.match(brief, /- `investigation-fundamentals`: `.*\/user-data\/shipped-skills\/investigation-fundamentals\/SKILL\.md`/);
  });

  it('finds every built-in skill in a repository without its own copies, from the copies that come with devaim', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    fs.rmSync(path.join(devaim.repoPath, '.claude', 'skills'), { recursive: true });
    await openSettingsSection(devaim, 'Skills');

    for (const { type, name, source } of BUILT_IN_SKILL_ROWS) {
      const row = devaim.page
        .getByRole('list', { name: `Skills of ${type}` })
        .getByRole('listitem')
        .filter({ hasText: name });
      await row.getByText(source, { exact: true }).waitFor();
      await row.getByText('Found', { exact: true }).waitFor();
    }
  });
});
