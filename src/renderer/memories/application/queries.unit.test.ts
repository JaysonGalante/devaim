import { QueryClient, type QueryKey, useQuery } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { settingsQuery } from '#renderer/settings/index.ts';
import { INVOKE_METHODS, type InvokeApi, type MemoryList, type NewMemory } from '#shared/contract';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { recordMarksOutside } from '#test-support/marks.ts';
import {
  type MemoryData,
  createMemory,
  deleteMemory,
  markMemoriesStale,
  memoriesQuery,
  memoryQuery,
  readMemoriesAgain,
  readMemoryToEdit,
  writeMemory,
} from './queries.ts';

type Gateway = MemoryData['memories'];

const list: MemoryList = {
  directory: '/home/me/.config/devaim/memories',
  memories: [
    {
      fileName: 'testing.md',
      modifiedAt: '2026-12-18T10:00:00.000Z',
      name: 'testing',
      description: 'Run the tests',
      type: 'feedback',
    },
  ],
};
const newMemory: NewMemory = { name: 'release', type: 'project', description: 'How to release', body: 'Tag, then push.' };

function setUpMemories(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient();
  const data: MemoryData = { queryClient, memories: devaim };
  return { devaim, queryClient, data };
}

// Fills every key of the memories, and a key of another context, so a test sees which ones a change marks stale.
function seedEveryKey(queryClient: QueryClient, devaim: FakeDevaim) {
  const keys: Record<string, QueryKey> = {
    list: memoriesQuery(devaim).queryKey,
    testing: memoryQuery(devaim, 'testing.md').queryKey,
    release: memoryQuery(devaim, 'release.md').queryKey,
    settings: settingsQuery(devaim).queryKey,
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
function answerLater(answer: unknown) {
  return () =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve(answer);
      }, 20);
    });
}

const READS = [
  {
    read: 'memoriesQuery',
    method: 'listMemories',
    options: (memories: Gateway) => memoriesQuery(memories),
    args: [],
  },
  {
    read: 'memoryQuery',
    method: 'readMemory',
    options: (memories: Gateway) => memoryQuery(memories, 'testing.md'),
    args: ['testing.md'],
  },
] as const;

describe('the memories', () => {
  it.each(READS)('$read reads through $method, with its arguments, each time it is asked for', async ({ method, options, args }) => {
    const answer = vi.fn().mockResolvedValueOnce({ answer: 'first' }).mockResolvedValueOnce({ answer: 'second' });
    const { devaim, queryClient } = setUpMemories({ [method]: answer });

    const read = [await queryClient.query(options(devaim) as never), await queryClient.query(options(devaim) as never)];

    expect(read).toEqual([{ answer: 'first' }, { answer: 'second' }]);
    expect(answer.mock.calls).toEqual([args, args]);
  });

  it('keeps apart the content of each memory', async () => {
    const { devaim, queryClient, data } = setUpMemories({ readMemory: (fileName) => Promise.resolve(`# ${fileName}`) });

    await Promise.all([readMemoryToEdit(data, 'testing.md'), readMemoryToEdit(data, 'release.md')]);

    expect([
      queryClient.getQueryData(memoryQuery(devaim, 'testing.md').queryKey),
      queryClient.getQueryData(memoryQuery(devaim, 'release.md').queryKey),
    ]).toEqual(['# testing.md', '# release.md']);
  });

  it('reads the content of a memory to edit each time it is opened, even when it is cached, and writes it', async () => {
    const answer = vi.fn().mockResolvedValueOnce('# First').mockResolvedValueOnce('# Second');
    const { devaim, queryClient, data } = setUpMemories({ readMemory: answer });

    const read = [await readMemoryToEdit(data, 'testing.md'), await readMemoryToEdit(data, 'testing.md')];

    expect(read).toEqual(['# First', '# Second']);
    expect(answer.mock.calls).toEqual([['testing.md'], ['testing.md']]);
    expect(queryClient.getQueryData(memoryQuery(devaim, 'testing.md').queryKey)).toBe('# Second');
  });

  it('gives the answer of a read of the same memory still running to a memory opened again', async () => {
    const answer = vi.fn().mockImplementationOnce(answerLater('# First')).mockResolvedValueOnce('# Second');
    const { data } = setUpMemories({ readMemory: answer });

    const read = await Promise.all([readMemoryToEdit(data, 'testing.md'), readMemoryToEdit(data, 'testing.md')]);

    expect(read).toEqual(['# First', '# First']);
    expect(answer.mock.calls).toEqual([['testing.md']]);
  });

  it('marks only the list stale each time Settings → Memories shows, and has a screen showing it read it again first', async () => {
    const readList = vi
      .fn()
      .mockResolvedValueOnce(list)
      .mockImplementationOnce(answerLater({ ...list, memories: [] }));
    const { devaim, queryClient } = setUpMemories({ listMemories: readList });
    const keys = seedEveryKey(queryClient, devaim);
    const screen = effectScope();
    const shown = screen.run(() => useQuery(memoriesQuery(devaim), queryClient));
    try {
      await vi.waitUntil(() => shown?.isFetching.value === false);

      await readMemoriesAgain(queryClient);

      expect(shown?.data.value?.memories).toEqual([]);
      expect(keys.listStale()).toEqual([]);
      expect(keys.listMarksOutside()).toEqual([]);
      expect(listCalledMethods(devaim)).toEqual(['listMemories']);
      expect(readList).toHaveBeenCalledTimes(2);
    } finally {
      screen.stop();
    }
  });

  it('marks the list stale for a change of another context without reading it, even while a screen shows it', async () => {
    const readList = vi.fn().mockResolvedValue(list);
    const { devaim, queryClient } = setUpMemories({ listMemories: readList });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(memoriesQuery(devaim), queryClient));
    try {
      await vi.waitUntil(() => shown?.isSuccess.value);

      await markMemoriesStale(queryClient);

      expect({
        reads: readList.mock.calls.length,
        isStale: queryClient.getQueryState(memoriesQuery(devaim).queryKey)?.isInvalidated,
      }).toEqual({
        reads: 1,
        isStale: true,
      });
    } finally {
      screen.stop();
    }
  });

  it('marks stale every memory and the list for a change of another context, with no call', async () => {
    const { devaim, queryClient } = setUpMemories();
    const keys = seedEveryKey(queryClient, devaim);

    await markMemoriesStale(queryClient);

    expect(keys.listStale()).toEqual(['list', 'release', 'testing']);
    expect(keys.listMarksOutside()).toEqual([]);
    expect(listCalledMethods(devaim)).toEqual([]);
  });
});

const write = (data: MemoryData) => writeMemory(data, 'testing.md', '# Edited');
const create = (data: MemoryData) => createMemory(data, newMemory);
const remove = (data: MemoryData) => deleteMemory(data, 'testing.md');

const CHANGES = [
  { change: 'writeMemory', run: write, args: ['testing.md', '# Edited'], answer: undefined, stale: ['list', 'testing'] },
  { change: 'createMemory', run: create, args: [newMemory], answer: 'release.md', stale: ['list', 'release'] },
  { change: 'deleteMemory', run: remove, args: ['testing.md'], answer: true, stale: ['list', 'testing'] },
  { change: 'deleteMemory', run: remove, args: ['testing.md'], answer: false, stale: [] },
] as const;

// What a change that fails marks stale: all it would have marked, every memory when it does not know the file name.
const FAILING_CHANGES = [
  { change: 'writeMemory', run: write, stale: ['list', 'testing'] },
  { change: 'createMemory', run: create, stale: ['list', 'release', 'testing'] },
  { change: 'deleteMemory', run: remove, stale: ['list', 'testing'] },
] as const;

describe('the changes of the memories', () => {
  it.each(CHANGES)(
    '$change, answered $answer, marks stale the memory it changes and the list, with no other call',
    async ({ change, run, args, answer, stale }) => {
      const { devaim, queryClient, data } = setUpMemories({ [change]: () => Promise.resolve(answer) });
      const keys = seedEveryKey(queryClient, devaim);

      const returned = await run(data);

      expect(returned).toEqual(answer);
      expect(devaim[change]).toHaveBeenCalledWith(...args);
      expect(keys.listWritten()).toEqual([]);
      expect(keys.listStale()).toEqual(stale);
      expect(keys.listMarksOutside()).toEqual([]);
      expect(listCalledMethods(devaim)).toEqual([change]);
    },
  );

  it.each(FAILING_CHANGES)(
    '$change marks stale all it would have marked when it fails, and fails the same way',
    async ({ change, run, stale }) => {
      const { devaim, queryClient, data } = setUpMemories({ [change]: () => Promise.reject(new Error('Name taken')) });
      const keys = seedEveryKey(queryClient, devaim);

      await expect(run(data)).rejects.toThrow('Name taken');

      expect(keys.listWritten()).toEqual([]);
      expect(keys.listStale()).toEqual(stale);
      expect(keys.listMarksOutside()).toEqual([]);
    },
  );

  // A screen shows the memories, another the memory the change marks; one of them answers its second read late, so that
  // the change, to end with both read again, has to wait for the mark of that one.
  it.each([
    ...CHANGES.filter(({ stale }) => stale.length > 0).flatMap(({ change, run, answer, stale }) =>
      (['list', 'content'] as const).map((late) => ({
        change,
        run,
        call: () => Promise.resolve(answer),
        ends: 'ends',
        fileName: (stale as readonly string[]).includes('release') ? 'release.md' : 'testing.md',
        late,
      })),
    ),
    ...FAILING_CHANGES.flatMap(({ change, run }) =>
      (['list', 'content'] as const).map((late) => ({
        change,
        run,
        call: () => Promise.reject(new Error('Name taken')),
        ends: 'fails',
        fileName: 'testing.md',
        late,
      })),
    ),
  ])(
    '$change has the screens showing the memories and $fileName read them again before it $ends, the $late answering late',
    async ({ change, run, call, fileName, late }) => {
      const answer = (value: unknown, isLate: boolean) => (isLate ? answerLater(value) : () => Promise.resolve(value));
      const readList = vi
        .fn()
        .mockResolvedValueOnce(list)
        .mockImplementationOnce(answer({ ...list, memories: [] }, late === 'list'));
      const readContent = vi
        .fn()
        .mockResolvedValueOnce('# First')
        .mockImplementationOnce(answer('# Second', late === 'content'));
      const { devaim, queryClient, data } = setUpMemories({ [change]: call, listMemories: readList, readMemory: readContent });
      const screen = effectScope();
      const shown = screen.run(() => ({
        list: useQuery(memoriesQuery(devaim), queryClient),
        content: useQuery(memoryQuery(devaim, fileName), queryClient),
      }));
      try {
        await vi.waitUntil(() => shown?.list.isSuccess.value && shown.content.isSuccess.value);

        await run(data).catch(() => null);

        expect([readList.mock.calls.length, readContent.mock.calls.length]).toEqual([2, 2]);
        expect([shown?.list.data.value?.memories, shown?.content.data.value]).toEqual([[], '# Second']);
      } finally {
        screen.stop();
      }
    },
  );
});
