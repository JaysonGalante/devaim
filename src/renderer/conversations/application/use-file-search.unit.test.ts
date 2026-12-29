import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import type { FoundFile } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { useFileSearch } from './use-file-search.ts';

const COUNT: FoundFile = { kind: 'file', path: 'src/count.ts' };
const TOTAL: FoundFile = { kind: 'file', path: 'src/total.ts' };
const { call: findProjectFiles, answers } = answerWhenTold<[string, string], FoundFile[]>();
vi.mock('./inject-conversations.ts', () => ({ injectConversations: () => ({ findProjectFiles: calls }) }));
const calls = vi.fn(findProjectFiles);

function startSearch() {
  const query = shallowRef<string | null>(null);
  const scope = effectScope();
  const search = scope.run(() => useFileSearch('project-1', () => query.value));
  if (!search) throw new Error('The scope did not run.');
  return {
    query,
    search,
    stop: () => {
      scope.stop();
    },
  };
}

describe('useFileSearch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    calls.mockClear();
    answers.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('searches once the user pauses, and not at each letter', async () => {
    const { query } = startSearch();

    for (const typed of ['', 'c', 'co']) {
      query.value = typed;
      await vi.advanceTimersByTimeAsync(79);
    }
    const whileTyping = calls.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1);

    expect({ whileTyping, calls: calls.mock.calls }).toEqual({ whileTyping: 0, calls: [['project-1', 'co']] });
  });

  it('keeps the last files until those of the last words come, and says so from the first key', async () => {
    const { query, search } = startSearch();
    query.value = 'co';
    await vi.advanceTimersByTimeAsync(80);
    answers[0]?.resolve([COUNT]);
    await vi.advanceTimersByTimeAsync(0);
    const first = [search.files.value, search.isSearching.value];

    query.value = 'to';
    const next = [search.files.value, search.isSearching.value];

    expect({ first, next }).toEqual({ first: [[COUNT], false], next: [[COUNT], true] });
  });

  it('leaves out an answer that comes after the next search', async () => {
    const { query, search } = startSearch();
    query.value = 'co';
    await vi.advanceTimersByTimeAsync(80);
    query.value = 'to';
    await vi.advanceTimersByTimeAsync(80);

    answers[1]?.resolve([TOTAL]);
    await vi.advanceTimersByTimeAsync(0);
    answers[0]?.resolve([COUNT]);
    await vi.advanceTimersByTimeAsync(0);

    expect([search.files.value, search.isSearching.value]).toEqual([[TOTAL], false]);
  });

  it('forgets the files once the user types no file, and finds none when the search fails', async () => {
    const { query, search } = startSearch();
    query.value = 'co';
    await vi.advanceTimersByTimeAsync(80);
    answers[0]?.resolve([COUNT]);
    await vi.advanceTimersByTimeAsync(0);

    query.value = null;
    const forgotten = [search.files.value, search.isSearching.value];
    query.value = 'to';
    await vi.advanceTimersByTimeAsync(80);
    answers[1]?.reject(new Error('OpenCode is gone'));
    await vi.advanceTimersByTimeAsync(0);

    expect({ forgotten, failed: [search.files.value, search.isSearching.value] }).toEqual({ forgotten: [[], false], failed: [[], false] });
  });

  it('searches no more once its screen is gone', async () => {
    const { query, stop } = startSearch();
    query.value = 'co';

    stop();
    await vi.advanceTimersByTimeAsync(80);
    await nextTick();

    expect(calls).not.toHaveBeenCalled();
  });
});
