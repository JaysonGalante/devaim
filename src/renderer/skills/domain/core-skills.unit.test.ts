import { describe, expect, it } from 'vitest';
import type { SkillSync } from '#shared/contract';
import { UserFacingError, encodeErrorMessage } from '#shared/errors.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';
import { generateCoreSkill } from '#test-support/generators/core-skill.ts';
import {
  EMPTY_SKILL_FORM,
  chooseRowAfterRemoval,
  describeFolderField,
  describeLastCheck,
  describeLastCheckFailure,
  describeMissingSkill,
  describeProjectTypeSkills,
  describeSkillsStatus,
  describeSource,
  describeSyncResult,
  describeUsage,
  toCoreSkillDraft,
} from './core-skills.ts';

const render = createTextRenderer('en');
const renderLine = (line: Text | null) => (line === null ? null : render(line));
const SYNC: SkillSync = { id: 'bug-triage', commit: null, checkedAt: '2026-12-20T07:00:00.000Z', errorMessage: null };
const fromGithub = (overrides: Parameters<typeof generateCoreSkill>[0] = {}) =>
  generateCoreSkill({ source: { kind: 'github', repo: 'acme/skills', ref: '', path: 'skills/triage' }, ...overrides });

describe('the core skills of Settings → Skills', () => {
  it('says what the agents of each project type do with their skills, and what each skill of a feature is used for', () => {
    expect(
      [
        describeProjectTypeSkills('bug'),
        describeProjectTypeSkills('dri'),
        describeProjectTypeSkills('feature'),
        describeProjectTypeSkills('free'),
        describeUsage('review'),
        describeUsage('brief'),
      ].map(render),
    ).toEqual([
      'The brief asks the agent to investigate with the skills turned on.',
      'The brief asks the agent to use the skills turned on.',
      'The skills used for the brief go in the brief. Each skill used as a review runs in the Review tab.',
      'The brief asks the agent to use the skills turned on.',
      'Used as a review',
      'Used for the brief',
    ]);
  });

  it('says where each skill comes from: a built-in skill of the repository falls back on the copy that comes with devaim', () => {
    expect(
      [
        generateCoreSkill({ source: { kind: 'app' }, isBuiltIn: true }),
        generateCoreSkill({ source: { kind: 'repository', path: '.claude/skills/investigate-bug' }, isBuiltIn: true }),
        generateCoreSkill({ source: { kind: 'repository', path: 'skills/triage' } }),
        fromGithub({ source: { kind: 'github', repo: 'acme/skills', ref: 'v2', path: 'skills/triage' } }),
        fromGithub(),
        generateCoreSkill({ source: { kind: 'plugin' } }),
      ].map((skill) => render(describeSource(skill))),
    ).toEqual([
      'Comes with devaim',
      "The project's repository: .claude/skills/investigate-bug, or else the copy that comes with devaim",
      "The project's repository: skills/triage",
      'GitHub: acme/skills, v2, skills/triage',
      'GitHub: acme/skills, default branch, skills/triage',
      'A Claude Code plugin',
    ]);
  });

  it('says how to find a skill turned on but not found, except one from GitHub, whose check says why', () => {
    const missing = { isEnabled: true, isFound: false };

    expect([
      describeMissingSkill(generateCoreSkill({ source: { kind: 'plugin' }, ...missing })),
      describeMissingSkill(generateCoreSkill({ source: { kind: 'repository', path: 'skills/triage' }, ...missing })),
      describeMissingSkill(fromGithub(missing)),
      describeMissingSkill(generateCoreSkill({ source: { kind: 'app' }, ...missing })),
      describeMissingSkill(generateCoreSkill({ source: { kind: 'plugin' }, isEnabled: false, isFound: false })),
      describeMissingSkill(generateCoreSkill({ source: { kind: 'plugin' }, isEnabled: true, isFound: true })),
    ]).toEqual([text('settings.skills.installPlugin'), text('settings.skills.notInMainClone'), null, null, null, null]);
  });

  it('tells the last check of a skill from GitHub: the commit it found, shortened, and why it failed, in the words of the main process', () => {
    const time = rawText('5 hours ago');

    expect({
      withCommit: render(describeLastCheck({ ...SYNC, commit: '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567' }, time)),
      withoutCommit: render(describeLastCheck(SYNC, time)),
      unfailed: describeLastCheckFailure(SYNC),
      failed: renderLine(describeLastCheckFailure({ ...SYNC, errorMessage: 'gh: Not Found (HTTP 404)' })),
      refused: renderLine(
        describeLastCheckFailure({ ...SYNC, errorMessage: encodeErrorMessage(new UserFacingError('errors.skills.invalidRef')) }),
      ),
    }).toEqual({
      withCommit: 'Commit 0a1b2c3, checked 5 hours ago',
      withoutCommit: 'Checked 5 hours ago',
      unfailed: null,
      failed: 'Last check failed: gh: Not Found (HTTP 404)',
      refused: 'Last check failed: Enter a branch, tag or commit, like main, or leave it empty for the default branch.',
    });
  });

  it('tells how Sync now went from the skills from GitHub that are turned on: none, all up to date, or how many checks failed', () => {
    const failed = { ...SYNC, errorMessage: 'gh: Not Found (HTTP 404)' };
    const turnedOff = fromGithub({ isEnabled: false, sync: failed });

    expect(
      [
        describeSyncResult([generateCoreSkill(), turnedOff]),
        describeSyncResult([fromGithub({ sync: SYNC }), fromGithub(), turnedOff]),
        describeSyncResult([fromGithub({ sync: failed }), fromGithub({ sync: failed }), fromGithub({ sync: SYNC }), turnedOff]),
      ].map(render),
    ).toEqual([
      'No skill comes from GitHub.',
      'The skills from GitHub are up to date.',
      'The check failed for 2 of the skills from GitHub.',
    ]);
  });

  it('says the status line: nothing until something happens, a message, or why a read or a change failed', () => {
    expect({
      none: describeSkillsStatus(null),
      message: describeSkillsStatus({ kind: 'message', message: text('settings.skills.checking') }),
      refused: renderLine(describeSkillsStatus({ kind: 'error', error: new UserFacingError('errors.skills.invalidName') })),
      failed: renderLine(describeSkillsStatus({ kind: 'error', error: new Error('EACCES: permission denied') })),
    }).toEqual({
      none: null,
      message: text('settings.skills.checking'),
      refused: 'A skill name uses lowercase letters, digits and dashes, like investigate-bug.',
      failed: 'EACCES: permission denied',
    });
  });

  it('shows in the empty folder field the folder of the name typed, trimmed, or of an example name, with a hint for each source', () => {
    const describe = (values: Parameters<typeof describeFolderField>[0]) => {
      const { placeholder, hint } = describeFolderField(values);
      return { placeholder, hint: render(hint) };
    };

    expect([
      describe({ name: '', sourceKind: 'repository' }),
      describe({ name: '  release-notes ', sourceKind: 'repository' }),
      describe({ name: 'release-notes', sourceKind: 'github' }),
      describe({ name: '   ', sourceKind: 'github' }),
      describe({ name: 'release-notes', sourceKind: 'plugin' }),
    ]).toEqual([
      { placeholder: '.claude/skills/bug-triage', hint: 'Leave it empty for .claude/skills/bug-triage.' },
      { placeholder: '.claude/skills/release-notes', hint: 'Leave it empty for .claude/skills/release-notes.' },
      { placeholder: 'skills/release-notes', hint: 'The folder that holds SKILL.md.' },
      { placeholder: 'skills/bug-triage', hint: 'The folder that holds SKILL.md.' },
      { placeholder: '.claude/skills/release-notes', hint: 'Leave it empty for .claude/skills/release-notes.' },
    ]);
  });

  it('asks to add the skill of the form, its name trimmed and the rest as typed, from the fields of its source only', () => {
    const values = { name: ' triage ', usage: 'brief', repo: ' acme/skills ', ref: ' v2 ', folder: ' skills/triage ' } as const;

    expect([
      toCoreSkillDraft('feature', { ...values, sourceKind: 'github' }),
      toCoreSkillDraft('bug', { ...values, sourceKind: 'repository' }),
      toCoreSkillDraft('free', { ...values, sourceKind: 'plugin' }),
      toCoreSkillDraft('dri', EMPTY_SKILL_FORM),
    ]).toEqual([
      {
        projectType: 'feature',
        name: 'triage',
        source: { kind: 'github', repo: ' acme/skills ', ref: ' v2 ', path: ' skills/triage ' },
        usage: 'brief',
      },
      { projectType: 'bug', name: 'triage', source: { kind: 'repository', path: ' skills/triage ' }, usage: 'brief' },
      { projectType: 'free', name: 'triage', source: { kind: 'plugin' }, usage: 'brief' },
      { projectType: 'dri', name: '', source: { kind: 'repository', path: '' }, usage: 'review' },
    ]);
  });

  it('gives the focus, once a row is removed, to the row that takes its place, else to the last row, and to none in an empty list', () => {
    expect([chooseRowAfterRemoval(1, 3), chooseRowAfterRemoval(3, 3), chooseRowAfterRemoval(0, 0)]).toEqual([1, 2, null]);
  });
});
