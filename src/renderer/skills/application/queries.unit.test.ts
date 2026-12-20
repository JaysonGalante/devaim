import { QueryClient, type QueryKey, useQuery } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { reviewsQuery, sessionHistoryQuery } from '#renderer/agents/index.ts';
import { settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import { type CoreSkillDraft, type CoreSkillView, INVOKE_METHODS, type InvokeApi } from '#shared/contract';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { changeSettingsExcept, generateSettings } from '#test-support/generators/settings.ts';
import { recordMarksOutside } from '#test-support/marks.ts';
import {
  type SkillData,
  addCoreSkill,
  connectSkills,
  coreSkillsQuery,
  readCoreSkillsAgain,
  removeCoreSkill,
  setCoreSkillEnabled,
  syncCoreSkills,
} from './queries.ts';

const skill: CoreSkillView = {
  id: 'skill-1',
  projectType: 'feature',
  name: 'security-review',
  source: { kind: 'repository', path: '.claude/skills/security-review' },
  usage: 'review',
  isBuiltIn: false,
  isEnabled: true,
  isFound: true,
  sync: null,
};
const draft: CoreSkillDraft = { projectType: 'feature', name: 'security-review', source: skill.source, usage: 'review' };
const answer = [skill];

function setUpSkills(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient();
  const data: SkillData = { queryClient, skills: devaim };
  return { devaim, queryClient, data };
}

// Fills the core skills, the reviews of two projects, and keys of other contexts, so a test sees which ones a change
// writes and which it marks stale.
function seedEveryKey(queryClient: QueryClient, devaim: FakeDevaim) {
  const keys: Record<string, QueryKey> = {
    coreSkills: coreSkillsQuery(devaim).queryKey,
    reviewsOne: reviewsQuery(devaim, 'project-1').queryKey,
    reviewsTwo: reviewsQuery(devaim, 'project-2').queryKey,
    sessions: sessionHistoryQuery(devaim).queryKey,
  };
  for (const [name, key] of Object.entries(keys)) queryClient.setQueryData(key, { seeded: name });
  return {
    listStale: () =>
      Object.entries(keys)
        .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
        .map(([name]) => name)
        .sort(),
    listWritten: () =>
      Object.entries(keys)
        .map(([name, key]) => [name, queryClient.getQueryData(key)])
        .filter(([name, cached]) => JSON.stringify(cached) !== JSON.stringify({ seeded: name })),
    listMarksOutside: recordMarksOutside(queryClient),
  };
}

function listCalledMethods(devaim: FakeDevaim): string[] {
  return INVOKE_METHODS.filter((method) => devaim[method].mock.calls.length > 0);
}

// A read that answers after a timer: only a change that waits for the screen to read again sees its answer.
function answerLater(later: unknown) {
  return () =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve(later);
      }, 20);
    });
}

describe('the core skills', () => {
  it('coreSkillsQuery reads through listCoreSkills each time it is asked for', async () => {
    const list = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce(answer);
    const { devaim, queryClient } = setUpSkills({ listCoreSkills: list });

    const read = [await queryClient.query(coreSkillsQuery(devaim)), await queryClient.query(coreSkillsQuery(devaim))];

    expect(read).toEqual([[], answer]);
    expect(list.mock.calls).toEqual([[], []]);
  });

  it('marks only the core skills stale each time Settings → Skills shows, and has a screen showing them read them again first', async () => {
    const list = vi.fn().mockResolvedValueOnce([]).mockImplementationOnce(answerLater(answer));
    const { devaim, queryClient } = setUpSkills({ listCoreSkills: list });
    const keys = seedEveryKey(queryClient, devaim);
    const screen = effectScope();
    const shown = screen.run(() => useQuery(coreSkillsQuery(devaim), queryClient));
    try {
      await vi.waitUntil(() => shown?.isFetching.value === false);

      await readCoreSkillsAgain(queryClient);

      expect(shown?.data.value).toEqual(answer);
      expect(keys.listStale()).toEqual([]);
      expect(keys.listMarksOutside()).toEqual([]);
      expect(listCalledMethods(devaim)).toEqual(['listCoreSkills']);
      expect(list).toHaveBeenCalledTimes(2);
    } finally {
      screen.stop();
    }
  });
});

const CHANGES = [
  { change: 'addCoreSkill', run: (data: SkillData) => addCoreSkill(data, draft), args: [draft] },
  { change: 'removeCoreSkill', run: (data: SkillData) => removeCoreSkill(data, 'skill-1'), args: ['skill-1'] },
  { change: 'setCoreSkillEnabled', run: (data: SkillData) => setCoreSkillEnabled(data, 'skill-1', false), args: ['skill-1', false] },
  { change: 'syncCoreSkills', run: (data: SkillData) => syncCoreSkills(data), args: [] },
] as const;

describe('the changes of the core skills', () => {
  it.each(CHANGES)(
    '$change writes the core skills it returns and marks stale the reviews of every project, with no other call',
    async ({ change, run, args }) => {
      const { devaim, queryClient, data } = setUpSkills({ [change]: () => Promise.resolve(answer) });
      const keys = seedEveryKey(queryClient, devaim);

      const returned = await run(data);

      expect(returned).toEqual(answer);
      expect(devaim[change]).toHaveBeenCalledWith(...args);
      expect(keys.listWritten()).toEqual([['coreSkills', answer]]);
      expect(keys.listStale()).toEqual(['reviewsOne', 'reviewsTwo']);
      expect(keys.listMarksOutside()).toEqual([]);
      expect(listCalledMethods(devaim)).toEqual([change]);
    },
  );

  it.each(CHANGES)(
    '$change marks stale the core skills and the reviews of every project when it fails, and fails the same way',
    async ({ change, run }) => {
      const { devaim, queryClient, data } = setUpSkills({ [change]: () => Promise.reject(new Error('GitHub refused')) });
      const keys = seedEveryKey(queryClient, devaim);

      await expect(run(data)).rejects.toThrow('GitHub refused');

      expect(keys.listWritten()).toEqual([]);
      expect(keys.listStale()).toEqual(['coreSkills', 'reviewsOne', 'reviewsTwo']);
      expect(keys.listMarksOutside()).toEqual([]);
    },
  );

  // A screen shows each key the change marks stale; one of them answers its second read late, so that the change, to
  // end with every screen read again, has to wait for the mark of that key.
  it.each([
    ...CHANGES.map(({ change, run }) => ({
      change,
      run,
      call: () => Promise.resolve(answer),
      ends: 'ends',
      shown: ['reviews'],
      late: 'reviews',
    })),
    ...CHANGES.flatMap(({ change, run }) =>
      (['coreSkills', 'reviews'] as const).map((late) => ({
        change,
        run,
        call: () => Promise.reject(new Error('GitHub refused')),
        ends: 'fails',
        shown: ['coreSkills', 'reviews'],
        late,
      })),
    ),
  ])(
    '$change has the screens showing $shown read them again before it $ends, $late answering late',
    async ({ change, run, call, shown, late }) => {
      const screens = {
        coreSkills: { method: 'listCoreSkills', options: coreSkillsQuery },
        reviews: { method: 'listReviews', options: (gateway: FakeDevaim) => reviewsQuery(gateway, 'project-1') },
      } as const;
      const reads = Object.fromEntries(
        shown.map((name) => [
          screens[name as keyof typeof screens].method,
          vi
            .fn()
            .mockResolvedValueOnce('first')
            .mockImplementationOnce(name === late ? answerLater('second') : () => Promise.resolve('second')),
        ]),
      );
      const { devaim, queryClient, data } = setUpSkills({ ...reads, [change]: call });
      const screen = effectScope();
      const queries = screen.run(() =>
        shown.map((name) => useQuery(screens[name as keyof typeof screens].options(devaim) as never, queryClient)),
      );
      try {
        await vi.waitUntil(() => queries?.every((query) => query.isSuccess.value));

        await run(data).catch(() => null);

        expect(Object.values(reads).map((read) => read.mock.calls.length)).toEqual(shown.map(() => 2));
        expect(queries?.map((query) => query.data.value)).toEqual(shown.map(() => 'second'));
      } finally {
        screen.stop();
      }
    },
  );
});

describe('the core skills that the settings and the syncs decide', () => {
  const settings = generateSettings();

  function setUpWatcher() {
    const { devaim, queryClient } = setUpSkills();
    writeSettings(queryClient, settings);
    const keys = seedEveryKey(queryClient, devaim);
    const disconnect = connectSkills({ queryClient, skills: devaim, settings: devaim });
    return { devaim, queryClient, keys, disconnect };
  }

  it('marks the core skills stale when the repository of the settings changes, with no call', () => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    writeSettings(queryClient, { ...settings, repoPath: '/repositories/other' });
    disconnect();

    expect(keys.listStale()).toEqual(['coreSkills']);
    expect(keys.listMarksOutside()).toEqual([]);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it('marks nothing when any other field of the settings changes', () => {
    const { queryClient, keys, disconnect } = setUpWatcher();

    writeSettings(queryClient, changeSettingsExcept(settings, ['repoPath']));
    disconnect();

    expect(keys.listStale()).toEqual([]);
  });

  it('marks stale the core skills and the reviews of every project when the main process synced the skills', () => {
    const { devaim, keys, disconnect } = setUpWatcher();

    devaim.emit('coreSkillsSynced', { checkedAt: '2026-12-18T10:00:00.000Z' });
    disconnect();

    expect(keys.listStale()).toEqual(['coreSkills', 'reviewsOne', 'reviewsTwo']);
    expect(keys.listMarksOutside()).toEqual([]);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it('marks nothing once it is disconnected', () => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    disconnect();
    writeSettings(queryClient, { ...settings, repoPath: '/repositories/other' });
    devaim.emit('coreSkillsSynced', { checkedAt: '2026-12-18T10:00:00.000Z' });

    expect(keys.listStale()).toEqual([]);
    expect(devaim.countListeners('coreSkillsSynced')).toBe(0);
    expect(queryClient.getQueryData(settingsQuery(devaim).queryKey)).toMatchObject({ repoPath: '/repositories/other' });
  });
});
