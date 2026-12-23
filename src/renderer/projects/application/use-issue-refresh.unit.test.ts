import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useIssueRefresh } from './use-issue-refresh.ts';

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await nextTick();
}

describe('useIssueRefresh', () => {
  it('runs until the issue is refreshed, then read again', async () => {
    const [refreshes, reads] = [answerWhenTold<[string], undefined>(), answerWhenTold<[], undefined>()];
    const app = createScreenApp({ devaim: createFakeDevaim({ refreshIssue: refreshes.call }) });
    const refresh = await app.mountComposable(() => useIssueRefresh('project-1', { onRefreshed: reads.call }));

    refresh.refresh();
    await settle();
    const whileRefreshed = { isRefreshing: refresh.isRefreshing.value, reads: reads.call.mock.calls.length };
    refreshes.answers[0]?.resolve(undefined);
    await settle();
    const whileRead = { isRefreshing: refresh.isRefreshing.value, reads: reads.call.mock.calls.length };
    reads.answers[0]?.resolve(undefined);
    await settle();

    expect({ asked: refreshes.call.mock.calls, whileRefreshed, whileRead, isRefreshing: refresh.isRefreshing.value }).toEqual({
      asked: [['project-1']],
      whileRefreshed: { isRefreshing: true, reads: 0 },
      whileRead: { isRefreshing: true, reads: 1 },
      isRefreshing: false,
    });
  });

  it('tells why it failed, reads nothing, and forgets the reason as the next one starts', async () => {
    const refreshIssue = vi.fn().mockRejectedValueOnce(new Error('HTTP 404')).mockResolvedValue(undefined);
    const onRefreshed = vi.fn(() => Promise.resolve());
    const app = createScreenApp({ devaim: createFakeDevaim({ refreshIssue }) });
    const refresh = await app.mountComposable(() => useIssueRefresh('project-1', { onRefreshed }));

    refresh.refresh();
    await settle();
    const onceFailed = {
      error: String(refresh.error.value),
      isRefreshing: refresh.isRefreshing.value,
      reads: onRefreshed.mock.calls.length,
    };
    refresh.refresh();
    await settle();

    expect({ onceFailed, error: refresh.error.value, reads: onRefreshed.mock.calls.length }).toEqual({
      onceFailed: { error: 'Error: HTTP 404', isRefreshing: false, reads: 0 },
      error: null,
      reads: 1,
    });
  });
});
