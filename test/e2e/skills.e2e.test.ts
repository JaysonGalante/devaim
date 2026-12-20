import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { holdMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';
import { addCoreSkillInSettings, openSettingsSection, showSettingsSection } from './support/settings-steps.ts';
import { waitForFocus } from './support/wait-until.ts';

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

  it('turns a built-in skill off and on, gives its switch the focus back each time, and keeps the choice', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Skills');
    const toggle = findSwitch(devaim, 'investigate-bug');
    const row = findRow(devaim, 'Bug investigation', 'investigate-bug');
    await row.getByText('Found', { exact: true }).waitFor();

    await toggle.click();
    await row.getByText('Found', { exact: true }).waitFor({ state: 'detached' });
    const off = { isOn: await toggle.isChecked(), isFocused: await waitForFocus(toggle), stored: readCoreSkillsFile(devaim).bug };
    await showSettingsSection(devaim, 'Memories');
    await showSettingsSection(devaim, 'Skills');
    const isOffWhenShownAgain = !(await toggle.isChecked());
    await toggle.click();
    await row.getByText('Found', { exact: true }).waitFor();

    assert.deepEqual(
      { off, isOffWhenShownAgain, on: { isOn: await toggle.isChecked(), isFocused: await waitForFocus(toggle) } },
      {
        off: { isOn: false, isFocused: true, stored: { disabledSkillIds: ['bug-investigate-bug'] } },
        isOffWhenShownAgain: true,
        on: { isOn: true, isFocused: true },
      },
    );
    assert.deepEqual(readCoreSkillsFile(devaim).bug, { disabledSkillIds: [] });
  });

  it('says why a skill is refused and keeps what was typed, then empties the form and focuses Name once a skill is added', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Skills');
    const form = devaim.page.getByRole('form', { name: 'Add a skill to Free project' });

    await addCoreSkillInSettings(devaim, 'Free project', { name: 'Bad Name', source: 'repository', folder: 'skills/release-notes' });
    await form
      .getByRole('alert')
      .getByText('A skill name uses lowercase letters, digits and dashes, like investigate-bug.', { exact: true })
      .waitFor();
    const refused = await readSkillForm(form);
    await form.getByLabel('Name', { exact: true }).fill('release-notes');
    await form.getByRole('button', { name: 'Add a skill to Free project', exact: true }).click();
    const row = findRow(devaim, 'Free project', 'release-notes');
    await row.getByText("The project's repository: skills/release-notes", { exact: true }).waitFor();

    assert.deepEqual(
      {
        refused,
        added: await readSkillForm(form),
        isNameFocused: await waitForFocus(form.getByLabel('Name', { exact: true })),
        isErrorShown: await form.getByRole('alert').isVisible(),
        row: await readRow(row, ['The main clone has no SKILL.md in this folder.', 'Not found']),
      },
      {
        refused: { name: 'Bad Name', source: 'repository', folder: 'skills/release-notes' },
        added: { name: '', source: 'repository', folder: '' },
        isNameFocused: true,
        isErrorShown: false,
        row: { 'The main clone has no SKILL.md in this folder.': true, 'Not found': true },
      },
    );
  });

  it('removes an added skill and gives the focus to the row that takes its place, to the row above, or to Add a skill', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Skills');
    for (const [type, name] of [
      ['Bug investigation', 'alpha-skill'],
      ['Bug investigation', 'beta-skill'],
      ['Free project', 'gamma-skill'],
    ] as const) {
      await addCoreSkillInSettings(devaim, type, { name, source: 'repository' });
      await findRemoveButton(devaim, name).waitFor();
    }

    const focusAfterRemoving = async (name: string, next: Locator) => {
      await findRemoveButton(devaim, name).click();
      await findRemoveButton(devaim, name).waitFor({ state: 'detached' });
      return waitForFocus(next);
    };

    assert.deepEqual(
      {
        nextRow: await focusAfterRemoving('alpha-skill', findRemoveButton(devaim, 'beta-skill')),
        rowAbove: await focusAfterRemoving('beta-skill', findSwitch(devaim, 'investigate-bug')),
        addASkill: await focusAfterRemoving(
          'gamma-skill',
          devaim.page.getByRole('region', { name: 'Free project' }).getByText('Add a skill', { exact: true }),
        ),
        isFreeEmpty: await devaim.page
          .getByRole('region', { name: 'Free project' })
          .getByText('No skill yet.', { exact: true })
          .isVisible(),
        stored: readCoreSkillsFile(devaim),
      },
      {
        nextRow: true,
        rowAbove: true,
        addASkill: true,
        isFreeEmpty: true,
        stored: { bug: { addedSkills: [] }, free: { addedSkills: [] } },
      },
    );
  });

  it('tells how Sync now went: no skill from GitHub, all up to date, or how many checks failed, with the reason in the row', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Skills');
    const syncNow = devaim.page.getByRole('button', { name: 'Sync now', exact: true });
    const findStatus = (message: string) => devaim.page.getByRole('status').getByText(message, { exact: true });

    await syncNow.click();
    await findStatus('No skill comes from GitHub.').waitFor();
    await addCoreSkillInSettings(devaim, 'Bug investigation', {
      name: 'bug-triage',
      source: 'github',
      repo: 'acme/skills',
      folder: 'skills/bug-triage',
    });
    await findRow(devaim, 'Bug investigation', 'bug-triage').getByText('Commit 0a1b2c3, checked just now', { exact: true }).waitFor();
    await syncNow.click();
    await findStatus('The skills from GitHub are up to date.').waitFor();
    await addCoreSkillInSettings(devaim, 'Free project', {
      name: 'lost-skill',
      source: 'github',
      repo: 'acme/missing',
      folder: 'skills/lost-skill',
    });
    const lostRow = findRow(devaim, 'Free project', 'lost-skill');
    await lostRow.getByText(/^Last check failed: .+/).waitFor();
    await syncNow.click();
    await findStatus('The check failed for 1 of the skills from GitHub.').waitFor();

    assert.deepEqual(
      await readRow(lostRow, [
        'GitHub: acme/missing, default branch, skills/lost-skill',
        'Checked just now',
        'Last check failed: gh: Not Found (HTTP 404)',
        'Not found',
      ]),
      {
        'GitHub: acme/missing, default branch, skills/lost-skill': true,
        'Checked just now': true,
        'Last check failed: gh: Not Found (HTTP 404)': true,
        'Not found': true,
      },
    );
  });

  it('says why the skills cannot be read when Settings → Skills shows again, and keeps the lists', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'core-skills.json': {} } });
    after(() => devaim.close());
    const skillsFile = path.join(devaim.rootPath, 'user-data', 'core-skills.json');
    await openSettingsSection(devaim, 'Skills');
    await findRow(devaim, 'Bug investigation', 'investigate-bug').getByText('Found', { exact: true }).waitFor();

    fs.chmodSync(skillsFile, 0o000);
    try {
      await showSettingsSection(devaim, 'Memories');
      await showSettingsSection(devaim, 'Skills');
      await devaim.page
        .getByRole('status')
        .getByText(/^EACCES: permission denied, open '.*core-skills\.json'$/)
        .waitFor();
    } finally {
      fs.chmodSync(skillsFile, 0o644);
    }

    assert.deepEqual(
      {
        rows: await devaim.page
          .getByRole('list', { name: /^Skills of / })
          .getByRole('listitem')
          .count(),
        isOn: await findSwitch(devaim, 'investigate-bug').isChecked(),
      },
      { rows: BUILT_IN_SKILL_ROWS.length, isOn: true },
    );
  });

  it('keeps a row and turns a switch back when its change cannot be saved, says why, and gives the switch the focus back, as the user approved', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'core-skills.json': {} } });
    after(() => devaim.close());
    const userDataPath = path.join(devaim.rootPath, 'user-data');
    const skillsFile = path.join(userDataPath, 'core-skills.json');
    await openSettingsSection(devaim, 'Skills');
    await addCoreSkillInSettings(devaim, 'Free project', { name: 'kept-skill', source: 'repository' });
    const removeButton = findRemoveButton(devaim, 'kept-skill');
    const toggle = findSwitch(devaim, 'investigate-bug');
    await removeButton.waitFor();

    fs.chmodSync(userDataPath, 0o555);
    try {
      await removeButton.click();
      await devaim.page
        .getByRole('status')
        .getByText(/^EACCES: permission denied, open '.*core-skills\.json\.\d+\.tmp'$/)
        .waitFor();
    } finally {
      fs.chmodSync(userDataPath, 0o755);
    }
    const isRowKept = await removeButton.isVisible();
    fs.chmodSync(skillsFile, 0o000);
    const releaseSave = await holdMainProcessCalls(devaim.app, 'setCoreSkillEnabled');
    try {
      await toggle.click();
      // The switch waits while it saves, which takes the focus from it, as in the old section. Chromium moves the
      // focus once it draws a frame, which the hidden window of the tests may not do during a quick save.
      await devaim.page.waitForFunction(() => document.activeElement === document.body, undefined, { polling: 100 });
      await releaseSave();
      await devaim.page
        .getByRole('status')
        .getByText(/^EACCES: permission denied, open '.*core-skills\.json'$/)
        .waitFor();
    } finally {
      fs.chmodSync(skillsFile, 0o644);
    }

    assert.deepEqual(
      {
        isRowKept,
        toggle: { isOn: await toggle.isChecked(), isEnabled: await toggle.isEnabled(), isFocused: await waitForFocus(toggle) },
      },
      { isRowKept: true, toggle: { isOn: true, isEnabled: true, isFocused: true } },
    );
  });

  it('keeps the focus on Sync now and on Add while they run, and on a Remove when Sync now ends, as the user approved', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Skills');
    const page = devaim.page;
    const syncNow = page.getByRole('button', { name: 'Sync now', exact: true });
    const form = page.getByRole('form', { name: 'Add a skill to Free project' });
    const addButton = form.getByRole('button', { name: 'Add a skill to Free project', exact: true });
    const findStatus = (message: string) => page.getByRole('status').getByText(message, { exact: true });

    const releaseAdd = await holdMainProcessCalls(devaim.app, 'addCoreSkill');
    await addCoreSkillInSettings(devaim, 'Free project', { name: 'kept-skill', source: 'repository' });
    const adding = { isFocused: await waitForFocus(addButton), unavailable: await addButton.getAttribute('aria-disabled') };
    await releaseAdd();
    await findRemoveButton(devaim, 'kept-skill').waitFor();
    const isNameFocusedOnceAdded = await waitForFocus(form.getByLabel('Name', { exact: true }));
    await form.getByLabel('Name', { exact: true }).fill('Bad Name');
    await addButton.click();
    await form
      .getByRole('alert')
      .getByText('A skill name uses lowercase letters, digits and dashes, like investigate-bug.', { exact: true })
      .waitFor();
    const isAddFocusedOnceRefused = await waitForFocus(addButton);

    const releaseSync = await holdMainProcessCalls(devaim.app, 'syncCoreSkills');
    await syncNow.click();
    await findStatus('Checking the skills from GitHub…').waitFor();
    const syncing = { isFocused: await waitForFocus(syncNow), unavailable: await syncNow.getAttribute('aria-disabled') };
    await releaseSync();
    await findStatus('No skill comes from GitHub.').waitFor();
    const isSyncNowFocusedOnceChecked = await waitForFocus(syncNow);

    const releaseNextSync = await holdMainProcessCalls(devaim.app, 'syncCoreSkills');
    await syncNow.click();
    await findStatus('Checking the skills from GitHub…').waitFor();
    await findRemoveButton(devaim, 'kept-skill').focus();
    await releaseNextSync();
    await findStatus('No skill comes from GitHub.').waitFor();

    assert.deepEqual(
      {
        adding,
        isNameFocusedOnceAdded,
        isAddFocusedOnceRefused,
        syncing,
        isSyncNowFocusedOnceChecked,
        isRemoveFocusedOnceChecked: await waitForFocus(findRemoveButton(devaim, 'kept-skill')),
      },
      {
        adding: { isFocused: true, unavailable: 'true' },
        isNameFocusedOnceAdded: true,
        isAddFocusedOnceRefused: true,
        syncing: { isFocused: true, unavailable: 'true' },
        isSyncNowFocusedOnceChecked: true,
        isRemoveFocusedOnceChecked: true,
      },
    );
  });
});

function findRow(devaim: DevaimSession, typeLabel: string, name: string): Locator {
  return devaim.page
    .getByRole('list', { name: `Skills of ${typeLabel}` })
    .getByRole('listitem')
    .filter({ has: devaim.page.getByText(name, { exact: true }) });
}

function findSwitch(devaim: DevaimSession, name: string): Locator {
  return devaim.page.getByRole('switch', { name: `Use the ${name} skill`, exact: true });
}

function findRemoveButton(devaim: DevaimSession, name: string): Locator {
  return devaim.page.getByRole('button', { name: `Remove the ${name} skill`, exact: true });
}

// Whether the row shows each line, whole: the lines of a row are not one text, but lines the screen draws apart.
async function readRow(row: Locator, lines: string[]): Promise<Record<string, boolean>> {
  return Object.fromEntries(await Promise.all(lines.map(async (line) => [line, await row.getByText(line, { exact: true }).isVisible()])));
}

async function readSkillForm(form: Locator) {
  return {
    name: await form.getByLabel('Name', { exact: true }).inputValue(),
    source: await form.getByLabel('Source', { exact: true }).inputValue(),
    folder: await form.getByLabel('Folder', { exact: true }).inputValue(),
  };
}

function readCoreSkillsFile(devaim: DevaimSession): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(devaim.rootPath, 'user-data', 'core-skills.json'), 'utf8')) as Record<string, unknown>;
}
