import { describe, expect, it, vi } from 'vitest';
import { projectTypesQuery } from '#renderer/projects/index.ts';
import type { CoreSkillDraft, CoreSkillView, InvokeApi } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateCoreSkill } from '#test-support/generators/core-skill.ts';
import { generateProjectTypeLabels } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { coreSkillsQuery, readCoreSkillsAgain } from './queries.ts';
import { type CoreSkills, useCoreSkills } from './use-core-skills.ts';

const BUILT_IN = generateCoreSkill({ projectType: 'bug', name: 'investigate-bug', isBuiltIn: true });
const OTHER_BUILT_IN = generateCoreSkill({
  projectType: 'bug',
  name: 'investigation-fundamentals',
  isBuiltIn: true,
  source: { kind: 'app' },
});
const ADDED = generateCoreSkill({ projectType: 'free', name: 'release-notes' });
const FROM_GITHUB = generateCoreSkill({
  projectType: 'feature',
  name: 'triage',
  source: { kind: 'github', repo: 'acme/skills', ref: '', path: 'skills/triage' },
});
const SKILLS = [OTHER_BUILT_IN, BUILT_IN, ADDED];
const DRAFT: CoreSkillDraft = { projectType: 'free', name: 'notes', source: { kind: 'plugin' }, usage: 'review' };

async function setUp(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim({ listCoreSkills: () => Promise.resolve(SKILLS), ...calls });
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(projectTypesQuery(devaim).queryKey, generateProjectTypeLabels());
  const skills = await app.mountComposable(() => useCoreSkills());
  await vi.waitFor(() => {
    expect(skills.skills.value).toBeDefined();
  });
  return { app, devaim, skills };
}

function readStatus(skills: CoreSkills) {
  return { status: skills.status.value, statusCount: skills.statusCount.value };
}

// A message of the status line, as the composable gives it.
const message = (key: Parameters<typeof text>[0], params?: Parameters<typeof text>[1]) => ({ kind: 'message', message: text(key, params) });

describe('useCoreSkills', () => {
  it('gives no skills until they are read, then the skills live, the project types the window read at start, and when they were read', async () => {
    const { call, answers } = answerWhenTold<[], CoreSkillView[]>();
    const devaim = createFakeDevaim({ listCoreSkills: call });
    const app = createScreenApp({ devaim });
    app.data.queryClient.setQueryData(projectTypesQuery(devaim).queryKey, generateProjectTypeLabels());
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'));
    try {
      const skills = await app.mountComposable(() => useCoreSkills());
      const before = { skills: skills.skills.value, readAt: skills.readAt.value };

      answers[0]?.resolve(SKILLS);
      await vi.waitFor(() => {
        expect(skills.skills.value).toEqual(SKILLS);
      });
      // vi.waitFor() moves the faked clock on at each check: whole seconds tell the times apart.
      const readAt = Math.floor(skills.readAt.value / 1000);
      vi.setSystemTime(new Date('2026-12-20T13:00:00.000Z'));
      app.data.queryClient.setQueryData(coreSkillsQuery(devaim).queryKey, [ADDED]);

      expect({
        before,
        readAt,
        written: { skills: skills.skills.value, readAt: Math.floor(skills.readAt.value / 1000) },
        projectTypes: skills.projectTypes.value,
        shown: readStatus(skills),
        fetchedTypes: devaim.fetchProjectTypes.mock.calls.length,
      }).toEqual({
        before: { skills: undefined, readAt: 0 },
        readAt: Date.parse('2026-12-20T12:00:00.000Z') / 1000,
        written: { skills: [ADDED], readAt: Date.parse('2026-12-20T13:00:00.000Z') / 1000 },
        projectTypes: generateProjectTypeLabels(),
        shown: { status: null, statusCount: 0 },
        fetchedTypes: 0,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('says on the status line why each read fails, even in the same words, keeps the skills it read, and leaves the line as it was once a read works', async () => {
    const failure = new Error('EACCES: permission denied');
    const list = vi
      .fn()
      .mockResolvedValueOnce(SKILLS)
      .mockRejectedValueOnce(failure)
      .mockRejectedValueOnce(failure)
      .mockResolvedValue([ADDED]);
    const { app, skills } = await setUp({ listCoreSkills: list });

    await readCoreSkillsAgain(app.data.queryClient);
    const first = { ...readStatus(skills), skills: skills.skills.value };
    await readCoreSkillsAgain(app.data.queryClient);
    const second = readStatus(skills);
    await readCoreSkillsAgain(app.data.queryClient);

    expect({ first, second, read: { ...readStatus(skills), skills: skills.skills.value } }).toEqual({
      first: { status: { kind: 'error', error: failure }, statusCount: 1, skills: SKILLS },
      second: { status: { kind: 'error', error: failure }, statusCount: 2 },
      read: { status: { kind: 'error', error: failure }, statusCount: 2, skills: [ADDED] },
    });
  });

  it('says why the first read failed, with no skills to show', async () => {
    const failure = new Error('EACCES: permission denied');
    const devaim = createFakeDevaim({ listCoreSkills: () => Promise.reject(failure) });
    const app = createScreenApp({ devaim });
    app.data.queryClient.setQueryData(projectTypesQuery(devaim).queryKey, generateProjectTypeLabels());
    const skills = await app.mountComposable(() => useCoreSkills());
    await vi.waitFor(() => {
      expect(skills.statusCount.value).toBe(1);
    });

    expect({ ...readStatus(skills), skills: skills.skills.value }).toEqual({
      status: { kind: 'error', error: failure },
      statusCount: 1,
      skills: undefined,
    });
  });

  it('keeps why a change failed on the status line while the next changes work', async () => {
    const failure = new Error('disk full');
    const set = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue(SKILLS);
    const { skills } = await setUp({
      setCoreSkillEnabled: set,
      removeCoreSkill: () => Promise.resolve(SKILLS),
      addCoreSkill: () => Promise.resolve(SKILLS),
    });

    await skills.setEnabled(BUILT_IN.id, false);
    await skills.setEnabled(BUILT_IN.id, false);
    await skills.remove(ADDED.id);
    await skills.add(DRAFT);

    expect(readStatus(skills)).toEqual({ status: { kind: 'error', error: failure }, statusCount: 1 });
  });

  it('says that Sync now checks, then how the check went, while it ignores another Sync now, and writes the skills it answers', async () => {
    const { call, answers } = answerWhenTold<[], CoreSkillView[]>();
    const { skills } = await setUp({ syncCoreSkills: call });

    const syncing = skills.syncNow();
    const ignored = skills.syncNow();
    const checking = { ...readStatus(skills), isSyncing: skills.isSyncing.value, calls: call.mock.calls.length };
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.resolve([...SKILLS, FROM_GITHUB]);
    await Promise.all([syncing, ignored]);

    expect({ checking, checked: { ...readStatus(skills), isSyncing: skills.isSyncing.value, skills: skills.skills.value } }).toEqual({
      checking: { status: message('settings.skills.checking'), statusCount: 1, isSyncing: true, calls: 1 },
      checked: { status: message('settings.skills.upToDate'), statusCount: 2, isSyncing: false, skills: [...SKILLS, FROM_GITHUB] },
    });
  });

  it('says why Sync now failed, after it said that it checks, and reads the skills again', async () => {
    const failure = new UserFacingError('errors.skills.invalidRepository');
    const { devaim, skills } = await setUp({ syncCoreSkills: () => Promise.reject(failure) });

    await skills.syncNow();

    expect({ ...readStatus(skills), isSyncing: skills.isSyncing.value, reads: devaim.listCoreSkills.mock.calls.length }).toEqual({
      status: { kind: 'error', error: failure },
      statusCount: 2,
      isSyncing: false,
      reads: 2,
    });
  });

  it('saves each switch on its own: the value asked for shows while it saves, the same switch is ignored meanwhile, and the skills it answers are written', async () => {
    const { call, answers } = answerWhenTold<[string, boolean], CoreSkillView[]>();
    const { skills } = await setUp({ setCoreSkillEnabled: call });

    const turningOff = skills.setEnabled(BUILT_IN.id, false);
    const ignored = await skills.setEnabled(BUILT_IN.id, true);
    const turningOtherOff = skills.setEnabled(OTHER_BUILT_IN.id, false);
    const switching = [...skills.switching.value];
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    answers[1]?.resolve([{ ...OTHER_BUILT_IN, isEnabled: false }, BUILT_IN, ADDED]);
    const otherEnd = await turningOtherOff;
    const afterOther = [...skills.switching.value];
    answers[0]?.resolve([{ ...OTHER_BUILT_IN, isEnabled: false }, { ...BUILT_IN, isEnabled: false }, ADDED]);

    expect({
      ignored,
      switching,
      otherEnd,
      afterOther,
      end: await turningOff,
      after: [...skills.switching.value],
      calls: call.mock.calls,
      skills: skills.skills.value?.map(({ isEnabled }) => isEnabled),
      shown: readStatus(skills),
    }).toEqual({
      ignored: 'ignored',
      switching: [
        [BUILT_IN.id, false],
        [OTHER_BUILT_IN.id, false],
      ],
      otherEnd: 'done',
      afterOther: [[BUILT_IN.id, false]],
      end: 'done',
      after: [],
      calls: [
        [BUILT_IN.id, false],
        [OTHER_BUILT_IN.id, false],
      ],
      skills: [false, false, true],
      shown: { status: null, statusCount: 0 },
    });
  });

  it('says why a switch could not be saved, shows the saved value again, and reads the skills again', async () => {
    const failure = new Error('EACCES: permission denied');
    const { devaim, skills } = await setUp({ setCoreSkillEnabled: () => Promise.reject(failure) });

    const end = await skills.setEnabled(BUILT_IN.id, false);

    expect({ end, switching: [...skills.switching.value], ...readStatus(skills), reads: devaim.listCoreSkills.mock.calls.length }).toEqual({
      end: 'failed',
      switching: [],
      status: { kind: 'error', error: failure },
      statusCount: 1,
      reads: 2,
    });
  });

  it('ends with why the change failed when the read that follows it fails too, having said both', async () => {
    const readFailure = new Error('EACCES: permission denied, open core-skills.json');
    const changeFailure = new Error('EACCES: permission denied, open core-skills.json.tmp');
    const list = vi.fn().mockResolvedValueOnce(SKILLS).mockRejectedValue(readFailure);
    const { skills } = await setUp({ listCoreSkills: list, removeCoreSkill: () => Promise.reject(changeFailure) });

    await skills.remove(ADDED.id);

    expect({ ...readStatus(skills), skills: skills.skills.value }).toEqual({
      status: { kind: 'error', error: changeFailure },
      statusCount: 2,
      skills: SKILLS,
    });
  });

  it('removes a skill and writes the skills it answers, leaving the status line as it was', async () => {
    const { devaim, skills } = await setUp({ removeCoreSkill: () => Promise.resolve([OTHER_BUILT_IN, BUILT_IN]) });

    await skills.remove(ADDED.id);

    expect({ skills: skills.skills.value, shown: readStatus(skills), calls: devaim.removeCoreSkill.mock.calls }).toEqual({
      skills: [OTHER_BUILT_IN, BUILT_IN],
      shown: { status: null, statusCount: 0 },
      calls: [[ADDED.id]],
    });
  });

  it('says why a removal failed, and keeps the skill', async () => {
    const failure = new Error('No added core skill with id free-release-notes.');
    const { skills } = await setUp({ removeCoreSkill: () => Promise.reject(failure) });

    await skills.remove(ADDED.id);

    expect({ ...readStatus(skills), skills: skills.skills.value }).toEqual({
      status: { kind: 'error', error: failure },
      statusCount: 1,
      skills: SKILLS,
    });
  });

  it('adds a skill per project type: another add of the same type is ignored while one runs, another type adds meanwhile, and the skills it answers are written', async () => {
    const { call, answers } = answerWhenTold<[CoreSkillDraft], CoreSkillView[]>();
    const { skills } = await setUp({ addCoreSkill: call });
    const bugDraft: CoreSkillDraft = { ...DRAFT, projectType: 'bug' };

    const adding = skills.add(DRAFT);
    const ignored = await skills.add({ ...DRAFT, name: 'other' });
    const addingBug = skills.add(bugDraft);
    const addingTypes = [...skills.addingTypes.value];
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    answers[0]?.resolve([...SKILLS, generateCoreSkill({ projectType: 'free', name: 'notes' })]);
    answers[1]?.resolve([
      ...SKILLS,
      generateCoreSkill({ projectType: 'free', name: 'notes' }),
      generateCoreSkill({ projectType: 'bug', name: 'notes' }),
    ]);

    expect({
      ignored,
      addingTypes,
      ends: await Promise.all([adding, addingBug]),
      after: [...skills.addingTypes.value],
      calls: call.mock.calls,
      names: skills.skills.value?.map(({ id }) => id),
      outcomes: [...skills.addOutcomes.value],
    }).toEqual({
      ignored: 'ignored',
      addingTypes: ['free', 'bug'],
      ends: ['done', 'done'],
      after: [],
      calls: [[DRAFT], [bugDraft]],
      names: [...SKILLS.map(({ id }) => id), 'free-notes', 'bug-notes'],
      outcomes: [
        ['free', { error: null, failures: 0 }],
        ['bug', { error: null, failures: 0 }],
      ],
    });
  });

  it('keeps why the last add of a project type failed, and how many failed, until its next add starts, leaving the status line as it was', async () => {
    const failure = new UserFacingError('errors.skills.invalidName');
    const { call, answers } = answerWhenTold<[CoreSkillDraft], CoreSkillView[]>();
    const { skills } = await setUp({ addCoreSkill: call });

    const first = skills.add(DRAFT);
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.reject(failure);
    const firstEnd = await first;
    const failed = skills.addOutcomes.value.get('free');
    const second = skills.add(DRAFT);
    const retrying = skills.addOutcomes.value.get('free');
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    answers[1]?.reject(failure);

    expect({
      firstEnd,
      failed,
      retrying,
      secondEnd: await second,
      again: skills.addOutcomes.value.get('free'),
      shown: readStatus(skills),
    }).toEqual({
      firstEnd: 'failed',
      failed: { error: failure, failures: 1 },
      retrying: { error: null, failures: 1 },
      secondEnd: 'failed',
      again: { error: failure, failures: 2 },
      shown: { status: null, statusCount: 0 },
    });
  });
});
