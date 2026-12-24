import { QueryClient, type QueryKey, queryOptions, useQuery } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { answerWhenTold } from '#test-support/answers.ts';
import { forget, isSame, markForNextShow, markStale, runChange, watchData, watchEachData, write } from './index.ts';

const NUMBER_KEY = queryOptions({ queryKey: ['test', 'number'] as const, queryFn: () => 0 }).queryKey;
const PROJECT_ONE_KEY = ['test', 'project', 'project-1'] as const;
const PROJECT_TWO_KEY = ['test', 'project', 'project-2'] as const;
const OTHER_KEY = ['other', 'number'] as const;
const KEYS: Record<string, QueryKey> = {
  number: NUMBER_KEY,
  projectOne: PROJECT_ONE_KEY,
  projectOneFile: [...PROJECT_ONE_KEY, 'file'],
  projectTwo: PROJECT_TWO_KEY,
  other: OTHER_KEY,
};

function setUpCache() {
  const queryClient = new QueryClient();
  for (const [name, key] of Object.entries(KEYS)) queryClient.setQueryData(key, { seeded: name });
  const listStale = () =>
    Object.entries(KEYS)
      .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
      .map(([name]) => name)
      .sort();
  return { queryClient, listStale };
}

// A read that answers after a timer: only a mark that waits for the screen to read again sees its answer.
function answerLater(answer: unknown) {
  return () =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve(answer);
      }, 20);
    });
}

function showScreen(queryClient: QueryClient, queryKey: QueryKey, read: () => Promise<unknown>) {
  const scope = effectScope();
  const query = scope.run(() => useQuery({ queryKey, queryFn: read }, queryClient));
  return {
    isShown: () => query?.isSuccess.value ?? false,
    read: () => query?.data.value,
    stop: () => {
      scope.stop();
    },
  };
}

describe('write', () => {
  it('writes the data to its key and returns it', () => {
    const { queryClient, listStale } = setUpCache();

    const written = write(queryClient, NUMBER_KEY, 2);

    expect(written).toBe(2);
    expect(queryClient.getQueryData(NUMBER_KEY)).toBe(2);
    expect(listStale()).toEqual([]);
  });
});

describe('markStale', () => {
  it('marks stale each key and the keys it starts, and no other', async () => {
    const { queryClient, listStale } = setUpCache();

    await markStale(queryClient, [NUMBER_KEY, PROJECT_ONE_KEY]);

    expect(listStale()).toEqual(['number', 'projectOne', 'projectOneFile']);
  });

  it('resolves once a screen showing a key it marks has read it again', async () => {
    const queryClient = new QueryClient();
    const read = vi
      .fn()
      .mockResolvedValueOnce({ read: 'first' })
      .mockImplementationOnce(answerLater({ read: 'second' }));
    const screen = showScreen(queryClient, NUMBER_KEY, read);
    try {
      await vi.waitUntil(() => screen.isShown());

      await markStale(queryClient, [NUMBER_KEY]);

      expect(read).toHaveBeenCalledTimes(2);
      expect(screen.read()).toEqual({ read: 'second' });
    } finally {
      screen.stop();
    }
  });
});

describe('markStale, while a key is read', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  it.each([{ end: 'answers' as const }, { end: 'fails' as const }])(
    'reads the key once more when that read $end, and resolves with this last read',
    async ({ end }) => {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { call: read, answers } = answerWhenTold<[], unknown>();
      const screen = showScreen(queryClient, NUMBER_KEY, read);
      const onMarked = vi.fn();
      try {
        const marked = markStale(queryClient, [NUMBER_KEY]).then(onMarked);
        await settle();
        const readsBefore = answers.length;
        if (end === 'answers') answers[0]?.resolve({ read: 'before the change' });
        else answers[0]?.reject(new Error('before the change'));
        await settle();
        const isResolvedBefore = onMarked.mock.calls.length > 0;
        answers[1]?.resolve({ read: 'after the change' });
        await marked;

        expect({ readsBefore, isResolvedBefore, reads: answers.length, shown: screen.read() }).toEqual({
          readsBefore: 1,
          isResolvedBefore: false,
          reads: 2,
          shown: { read: 'after the change' },
        });
      } finally {
        screen.stop();
      }
    },
  );

  it.each([
    { reading: 'read for the first time', data: undefined },
    { reading: 'read again', data: 0 },
  ])('keeps a key that no screen shows marked for the next one, when it is $reading', async ({ data }) => {
    const queryClient = new QueryClient();
    if (data !== undefined) queryClient.setQueryData(NUMBER_KEY, data);
    const { call: read, answers } = answerWhenTold<[], number>();
    const firstRead = queryClient.query({ queryKey: NUMBER_KEY, queryFn: read });

    const marked = markStale(queryClient, [NUMBER_KEY]);
    await settle();
    answers[0]?.resolve(1);
    await firstRead;
    await marked;

    expect({ reads: answers.length, isStale: queryClient.getQueryState(NUMBER_KEY)?.isInvalidated }).toEqual({ reads: 1, isStale: true });
  });

  it('starts one read only when the key holds data, even while it is read again', async () => {
    const queryClient = new QueryClient();
    const { call: read, answers } = answerWhenTold<[], unknown>();
    const screen = showScreen(queryClient, NUMBER_KEY, read);
    try {
      answers[0]?.resolve({ read: 'first' });
      await settle();
      void queryClient.refetchQueries({ queryKey: NUMBER_KEY });
      await settle();

      const marked = markStale(queryClient, [NUMBER_KEY]);
      await settle();
      for (const answer of answers) answer.resolve({ read: 'last' });
      await marked;

      expect({ reads: answers.length, shown: screen.read() }).toEqual({ reads: 3, shown: { read: 'last' } });
    } finally {
      screen.stop();
    }
  });

  it('starts one read after that first read, however many marks wait for it', async () => {
    const queryClient = new QueryClient();
    const { call: read, answers } = answerWhenTold<[], unknown>();
    const screen = showScreen(queryClient, NUMBER_KEY, read);
    try {
      const marked = Promise.all([1, 2, 3].map(() => markStale(queryClient, [NUMBER_KEY])));
      await settle();
      answers[0]?.resolve({ read: 'before the changes' });
      await settle();
      for (const answer of answers) answer.resolve({ read: 'after the changes' });
      await marked;

      expect({ reads: answers.length, shown: screen.read() }).toEqual({ reads: 2, shown: { read: 'after the changes' } });
    } finally {
      screen.stop();
    }
  });

  it('reads each of the keys it marks again, without waiting for the slowest first read', async () => {
    const queryClient = new QueryClient();
    const names = ['quick', 'slow', 'held'] as const;
    const reads = names.map(() => answerWhenTold<[], string>());
    const [quick, slow, held] = reads;
    queryClient.setQueryData([...PROJECT_ONE_KEY, 'held'], 'before');
    const screens = names.map((name, index) => showScreen(queryClient, [...PROJECT_ONE_KEY, name], reads[index]?.call ?? vi.fn()));
    try {
      held?.answers[0]?.resolve('before');
      await settle();

      const marked = markStale(queryClient, [PROJECT_ONE_KEY]);
      await settle();
      quick?.answers[0]?.resolve('before');
      await settle();
      const whileSlow = reads.map(({ answers }) => answers.length);
      slow?.answers[0]?.resolve('before');
      await settle();
      for (const { answers } of reads) answers[1]?.resolve('after');
      await marked;

      expect({ whileSlow, reads: reads.map(({ answers }) => answers.length), shown: screens.map((screen) => screen.read()) }).toEqual({
        whileSlow: [2, 1, 2],
        reads: [2, 2, 2],
        shown: ['after', 'after', 'after'],
      });
    } finally {
      for (const screen of screens) screen.stop();
    }
  });

  it('leaves alone the first read of a key it does not mark', async () => {
    const queryClient = new QueryClient();
    const { call: read, answers } = answerWhenTold<[], number>();
    const screen = showScreen(queryClient, OTHER_KEY, read);
    try {
      await markStale(queryClient, [NUMBER_KEY]);
      answers[0]?.resolve(1);
      await settle();

      expect({ reads: answers.length, shown: screen.read() }).toEqual({ reads: 1, shown: 1 });
    } finally {
      screen.stop();
    }
  });
});

describe('markForNextShow', () => {
  it('marks stale each key and the keys it starts, and no other', async () => {
    const { queryClient, listStale } = setUpCache();

    await markForNextShow(queryClient, [NUMBER_KEY, PROJECT_ONE_KEY]);

    expect(listStale()).toEqual(['number', 'projectOne', 'projectOneFile']);
  });

  it('has no screen read the key again, even one that shows it', async () => {
    const queryClient = new QueryClient();
    const read = vi.fn().mockResolvedValue({ read: 'first' });
    const screen = showScreen(queryClient, NUMBER_KEY, read);
    try {
      await vi.waitUntil(() => screen.isShown());

      await markForNextShow(queryClient, [NUMBER_KEY]);
      await nextTick();

      expect({ reads: read.mock.calls.length, isFetching: queryClient.isFetching() }).toEqual({ reads: 1, isFetching: 0 });
    } finally {
      screen.stop();
    }
  });
});

describe('forget', () => {
  it('empties each key and the keys it starts, and no other', async () => {
    const { queryClient, listStale } = setUpCache();

    await forget(queryClient, [NUMBER_KEY, PROJECT_ONE_KEY]);

    const kept = Object.keys(KEYS).filter((name) => queryClient.getQueryData(KEYS[name] as QueryKey) !== undefined);
    expect({ kept, stale: listStale() }).toEqual({ kept: ['projectTwo', 'other'], stale: [] });
  });

  it('forgets why the last read failed, and has a screen that shows the key read it again', async () => {
    const queryClient = new QueryClient();
    const read = vi.fn<() => Promise<unknown>>().mockRejectedValueOnce(new Error('No network')).mockResolvedValue('read');
    const scope = effectScope();
    const query = scope.run(() => useQuery({ queryKey: NUMBER_KEY, queryFn: read, retry: false }, queryClient));
    await vi.waitUntil(() => query?.isError.value);

    await forget(queryClient, [NUMBER_KEY]);

    await vi.waitUntil(() => query?.isSuccess.value);
    expect({ data: query?.data.value, error: query?.error.value }).toEqual({ data: 'read', error: null });
    scope.stop();
  });
});

describe('runChange', () => {
  it('returns what the call answers and marks nothing when it succeeds', async () => {
    const markOnFailure = vi.fn(() => Promise.resolve());

    const answer = await runChange(() => Promise.resolve('changed'), markOnFailure);

    expect(answer).toBe('changed');
    expect(markOnFailure).not.toHaveBeenCalled();
  });

  it.each([
    { failure: 'rejects', call: () => Promise.reject(new Error('OpenCode stopped')) },
    {
      failure: 'throws before it returns a promise',
      call: (): Promise<never> => {
        throw new Error('OpenCode stopped');
      },
    },
  ])('marks, then fails the same way, when the call $failure', async ({ call }) => {
    const events: string[] = [];
    const markOnFailure = vi.fn(async () => {
      await Promise.resolve();
      events.push('marked');
    });

    await expect(
      runChange(call, markOnFailure).catch((error: unknown) => {
        events.push('failed');
        throw error;
      }),
    ).rejects.toThrow('OpenCode stopped');

    expect(events).toEqual(['marked', 'failed']);
  });
});

describe('watchData', () => {
  it('passes what the key held and what it holds now each time new data is written, until it is stopped', () => {
    const { queryClient, listStale } = setUpCache();
    write(queryClient, NUMBER_KEY, 1);
    const findStaleKeys = vi.fn((previous: number, next: number) => (next > previous ? [PROJECT_ONE_KEY] : [PROJECT_TWO_KEY]));
    const stop = watchData(queryClient, NUMBER_KEY, findStaleKeys);

    write(queryClient, NUMBER_KEY, 2);
    write(queryClient, NUMBER_KEY, 0);
    stop();
    write(queryClient, NUMBER_KEY, 3);

    expect(findStaleKeys.mock.calls).toEqual([
      [1, 2],
      [2, 0],
    ]);
    expect(listStale()).toEqual(['projectOne', 'projectOneFile', 'projectTwo']);
  });

  it('marks nothing on the first data of the key, nor when the key is marked stale', async () => {
    const queryClient = new QueryClient();
    const findStaleKeys = vi.fn(() => [OTHER_KEY]);
    const stop = watchData(queryClient, NUMBER_KEY, findStaleKeys);

    write(queryClient, NUMBER_KEY, 1);
    await markStale(queryClient, [NUMBER_KEY]);
    stop();

    expect(findStaleKeys).not.toHaveBeenCalled();
  });

  it.each([
    { label: 'has a screen showing the data it marks read it again', mark: undefined, reads: 2 },
    { label: 'leaves the data for the next show when told to mark it so', mark: markForNextShow, reads: 1 },
  ])('$label', async ({ mark, reads }) => {
    const queryClient = new QueryClient();
    write(queryClient, NUMBER_KEY, 1);
    const read = vi.fn().mockResolvedValue({ read: 'first' });
    const screen = showScreen(queryClient, OTHER_KEY, read);
    const stop = watchData(queryClient, NUMBER_KEY, () => [OTHER_KEY], mark);
    try {
      await vi.waitUntil(() => screen.isShown());

      write(queryClient, NUMBER_KEY, 2);
      // Vue Query starts the read of a mark on the next tick.
      await nextTick();
      await vi.waitUntil(() => queryClient.isFetching() === 0);

      expect({ reads: read.mock.calls.length, isStale: queryClient.getQueryState(OTHER_KEY)?.isInvalidated }).toEqual({
        reads,
        isStale: reads === 1,
      });
    } finally {
      stop();
      screen.stop();
    }
  });

  it('compares with what the key last held once it is removed', () => {
    const queryClient = new QueryClient();
    write(queryClient, NUMBER_KEY, 1);
    const findStaleKeys = vi.fn(() => []);
    const stop = watchData(queryClient, NUMBER_KEY, findStaleKeys);

    queryClient.removeQueries({ queryKey: NUMBER_KEY });
    write(queryClient, NUMBER_KEY, 2);
    stop();

    expect(findStaleKeys.mock.calls).toEqual([[1, 2]]);
  });

  it('ignores the other keys', () => {
    const { queryClient } = setUpCache();
    const findStaleKeys = vi.fn(() => []);
    const stop = watchData(queryClient, NUMBER_KEY, findStaleKeys);

    queryClient.setQueryData(OTHER_KEY, 'changed');
    queryClient.setQueryData(['test', 'number', 'more'], 'changed');
    stop();

    expect(findStaleKeys).not.toHaveBeenCalled();
  });
});

describe('watchEachData', () => {
  // The keys of a family: ['test', 'project', <project id>, <file name>].
  const findFile = (queryKey: QueryKey) => {
    const [scope, kind, projectId, fileName] = queryKey;
    return scope === 'test' && kind === 'project' && typeof projectId === 'string' && typeof fileName === 'string'
      ? { projectId, fileName }
      : null;
  };
  const fileKey = (projectId: string, fileName: string) => ['test', 'project', projectId, fileName] as const;

  it('passes the key it found, what the key held and what it holds now, each time other data is written, until it is stopped', () => {
    const { queryClient, listStale } = setUpCache();
    queryClient.setQueryData(fileKey('project-1', 'issue.md'), '# Before');
    const findStaleKeys = vi.fn((found: { projectId: string }) => [['test', 'project', found.projectId] as const]);
    const stop = watchEachData(queryClient, findFile, findStaleKeys);

    queryClient.setQueryData(fileKey('project-1', 'issue.md'), '# After');
    queryClient.setQueryData(fileKey('project-1', 'issue.md'), '# After');
    stop();
    queryClient.setQueryData(fileKey('project-2', 'issue.md'), '# Too late');

    expect(findStaleKeys.mock.calls).toEqual([[{ projectId: 'project-1', fileName: 'issue.md' }, '# Before', '# After']]);
    expect(listStale()).toEqual(['projectOne', 'projectOneFile']);
  });

  it('marks on the first data of a key, as an event may bring it, with nothing before', () => {
    const { queryClient, listStale } = setUpCache();
    const findStaleKeys = vi.fn(() => [OTHER_KEY]);
    const stop = watchEachData(queryClient, findFile, findStaleKeys);

    queryClient.setQueryData(fileKey('project-2', 'decisions.md'), null);
    stop();

    expect(findStaleKeys.mock.calls).toEqual([[{ projectId: 'project-2', fileName: 'decisions.md' }, undefined, null]]);
    expect(listStale()).toEqual(['other']);
  });

  it('compares each key with what it last held, apart from the others, removed or marked stale', async () => {
    const queryClient = new QueryClient();
    const findStaleKeys = vi.fn<(found: unknown) => QueryKey[]>(() => []);
    const stop = watchEachData(queryClient, findFile, findStaleKeys);

    queryClient.setQueryData(fileKey('project-1', 'issue.md'), 'one');
    queryClient.setQueryData(fileKey('project-2', 'issue.md'), 'two');
    await markStale(queryClient, [fileKey('project-1', 'issue.md')]);
    queryClient.removeQueries({ queryKey: fileKey('project-2', 'issue.md') });
    queryClient.setQueryData(fileKey('project-1', 'issue.md'), 'one');
    queryClient.setQueryData(fileKey('project-2', 'issue.md'), 'two');
    stop();

    expect(findStaleKeys.mock.calls.map(([found]) => found)).toEqual([
      { projectId: 'project-1', fileName: 'issue.md' },
      { projectId: 'project-2', fileName: 'issue.md' },
    ]);
  });

  it('ignores the keys it does not find', () => {
    const { queryClient } = setUpCache();
    const findStaleKeys = vi.fn(() => []);
    const stop = watchEachData(queryClient, findFile, findStaleKeys);

    queryClient.setQueryData(NUMBER_KEY, 4);
    queryClient.setQueryData(PROJECT_ONE_KEY, 'changed');
    stop();

    expect(findStaleKeys).not.toHaveBeenCalled();
  });
});

describe('isSame', () => {
  it.each([
    { left: { a: 1, b: [1, 2] }, right: { b: [1, 2], a: 1 }, isSameData: true },
    { left: [1, 2], right: [2, 1], isSameData: false },
    { left: { a: 1 }, right: { a: '1' }, isSameData: false },
    { left: 'text', right: 'text', isSameData: true },
  ])('tells whether $left and $right hold the same data', ({ left, right, isSameData }) => {
    expect(isSame(left, right)).toBe(isSameData);
  });
});
