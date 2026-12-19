import { QueryClient, useQuery } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { notificationsQuery } from '#renderer/notifications/index.ts';
import { INVOKE_METHODS, type InvokeApi, type UpdateState } from '#shared/contract';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateRelease } from '#test-support/generators/release.ts';
import { recordMarksOutside } from '#test-support/marks.ts';
import { type UpdateData, checkForUpdate, connectUpdates, readUpdateStateAgain, updateStateQuery } from './queries.ts';

const neverChecked: UpdateState = { currentVersion: '0.6.0', check: null };
const release = generateRelease({ version: '0.7.0' });
const available: UpdateState = {
  currentVersion: '0.6.0',
  check: {
    status: 'available',
    release,
    installer: { name: 'devaim-0.7.0-arm64.dmg', size: 205_000_000 },
    checkedAt: '2026-12-18T10:00:00.000Z',
  },
};

function setUpUpdates(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient();
  const data: UpdateData = { queryClient, updates: devaim };
  return { devaim, queryClient, data };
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

describe('the state of the updates', () => {
  it('updateStateQuery reads through fetchUpdateState each time it is asked for', async () => {
    const answer = vi.fn().mockResolvedValueOnce(neverChecked).mockResolvedValueOnce(available);
    const { devaim, queryClient } = setUpUpdates({ fetchUpdateState: answer });

    const read = [await queryClient.query(updateStateQuery(devaim)), await queryClient.query(updateStateQuery(devaim))];

    expect(read).toEqual([neverChecked, available]);
    expect(answer.mock.calls).toEqual([[], []]);
  });
});

describe('checking for an update', () => {
  it('writes the state it returns, with no other call', async () => {
    const { devaim, queryClient, data } = setUpUpdates({ checkForUpdate: () => Promise.resolve(available) });
    queryClient.setQueryData(updateStateQuery(devaim).queryKey, neverChecked);
    queryClient.setQueryData(notificationsQuery(devaim).queryKey, []);

    const listMarksOutside = recordMarksOutside(queryClient);

    const returned = await checkForUpdate(data);

    expect(returned).toEqual(available);
    expect(queryClient.getQueryData(updateStateQuery(devaim).queryKey)).toEqual(available);
    expect(queryClient.getQueryState(updateStateQuery(devaim).queryKey)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(notificationsQuery(devaim).queryKey)?.isInvalidated).toBe(false);
    expect(listMarksOutside()).toEqual([]);
    expect(listCalledMethods(devaim)).toEqual(['checkForUpdate']);
  });

  it('marks the state stale when it fails, and fails the same way, once a screen showing it read it again', async () => {
    const read = vi.fn().mockResolvedValueOnce(neverChecked).mockImplementationOnce(answerLater(available));
    const { devaim, queryClient, data } = setUpUpdates({
      checkForUpdate: () => Promise.reject(new Error('GitHub CLI missing')),
      fetchUpdateState: read,
    });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(updateStateQuery(devaim), queryClient));
    try {
      await vi.waitUntil(() => shown?.isSuccess.value);

      await expect(checkForUpdate(data)).rejects.toThrow('GitHub CLI missing');

      expect(read).toHaveBeenCalledTimes(2);
      expect(shown?.data.value).toEqual(available);
    } finally {
      screen.stop();
    }
  });
});

describe('reading the state again when Settings → About shows', () => {
  it('marks the state stale, and resolves once a screen showing it read it again, with no other call', async () => {
    const read = vi.fn().mockResolvedValueOnce(neverChecked).mockImplementationOnce(answerLater(available));
    const { devaim, queryClient } = setUpUpdates({ fetchUpdateState: read });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(updateStateQuery(devaim), queryClient));
    try {
      await vi.waitUntil(() => shown?.isSuccess.value);
      const listMarksOutside = recordMarksOutside(queryClient);

      await readUpdateStateAgain(queryClient);

      expect({ reads: read.mock.calls.length, data: shown?.data.value, marksOutside: listMarksOutside() }).toEqual({
        reads: 2,
        data: available,
        marksOutside: [],
      });
      expect(listCalledMethods(devaim)).toEqual(['fetchUpdateState']);
    } finally {
      screen.stop();
    }
  });
});

describe('the state that updateChecked brings', () => {
  it('writes each state, read or not, with no call, until it is disconnected', () => {
    const { devaim, queryClient } = setUpUpdates();
    const disconnect = connectUpdates({ queryClient, updates: devaim });
    const listMarksOutside = recordMarksOutside(queryClient);

    devaim.emit('updateChecked', available);
    const whileConnected = queryClient.getQueryData(updateStateQuery(devaim).queryKey);
    disconnect();
    devaim.emit('updateChecked', neverChecked);

    expect(whileConnected).toEqual(available);
    expect(queryClient.getQueryData(updateStateQuery(devaim).queryKey)).toEqual(available);
    expect(queryClient.getQueryState(updateStateQuery(devaim).queryKey)?.isInvalidated).toBe(false);
    expect(listMarksOutside()).toEqual([]);
    expect(listCalledMethods(devaim)).toEqual([]);
    expect(devaim.countListeners('updateChecked')).toBe(0);
  });
});
