import { describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick } from 'vue';
import type { AccountsSummary, InvokeApi } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateAccounts } from '#test-support/generators/settings.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { accountsQuery, readAccountsAgain } from './queries.ts';
import { useAccounts } from './use-accounts.ts';

const SIGNED_IN = generateAccounts();
const SIGNED_OUT = generateAccounts({ claudeCode: { isInstalled: true, isLoggedIn: false } });
const READ_FAILURE = new UserFacingError('errors.settings.keychainUnavailable');
const LOG_OUT_FAILURE = new Error('claude crashed');

async function setUp(calls: Partial<InvokeApi>) {
  const app = createScreenApp({ devaim: createFakeDevaim(calls) });
  let accounts: ReturnType<typeof useAccounts> | undefined;
  const { mounted } = await app.mountScreen(
    defineComponent(() => {
      accounts = useAccounts();
      return () => null;
    }),
    {},
  );
  if (!accounts) throw new Error('The screen did not call useAccounts().');
  return { app, mounted, accounts };
}

function readState({ accounts, error, isLoggingOut }: ReturnType<typeof useAccounts>) {
  return { accounts: accounts.value, error: error.value, isLoggingOut: isLoggingOut.value };
}

describe('useAccounts', () => {
  it('reads the accounts, and has none until the main process answers', async () => {
    const { call: fetchAccounts, answers } = answerWhenTold<[], AccountsSummary>();
    const { accounts } = await setUp({ fetchAccounts });
    const beforeAnswer = readState(accounts);

    answers[0]?.resolve(SIGNED_IN);

    await vi.waitFor(() => {
      expect(accounts.accounts.value).toEqual(SIGNED_IN);
    });
    expect({ beforeAnswer, reads: fetchAccounts.mock.calls.length }).toEqual({
      beforeAnswer: { accounts: undefined, error: null, isLoggingOut: false },
      reads: 1,
    });
  });

  it('says why the accounts could not be read, until a read succeeds', async () => {
    const fetchAccounts = vi.fn<() => Promise<AccountsSummary>>().mockRejectedValueOnce(READ_FAILURE).mockResolvedValueOnce(SIGNED_IN);
    const { app, accounts } = await setUp({ fetchAccounts });
    await vi.waitFor(() => {
      expect(accounts.error.value).toBe(READ_FAILURE);
    });

    accounts.readAgain();

    await vi.waitFor(() => {
      expect(readState(accounts)).toEqual({ accounts: SIGNED_IN, error: null, isLoggingOut: false });
    });
    expect(app.devaim.fetchAccounts).toHaveBeenCalledTimes(2);
  });

  it('follows the accounts that another change writes, such as a sign-in elsewhere', async () => {
    const { app, accounts } = await setUp({ fetchAccounts: () => Promise.resolve(SIGNED_IN) });
    await vi.waitFor(() => {
      expect(accounts.accounts.value).toEqual(SIGNED_IN);
    });

    app.data.queryClient.setQueryData(accountsQuery(app.data.settings).queryKey, SIGNED_OUT);
    await nextTick();

    expect(accounts.accounts.value).toEqual(SIGNED_OUT);
  });

  it('reads the accounts again when told, as once a sign-in ends, and when the settings view shows them', async () => {
    const fetchAccounts = vi.fn<() => Promise<AccountsSummary>>().mockResolvedValueOnce(SIGNED_OUT).mockResolvedValue(SIGNED_IN);
    const { app, accounts } = await setUp({ fetchAccounts });
    await vi.waitFor(() => {
      expect(accounts.accounts.value).toEqual(SIGNED_OUT);
    });

    accounts.readAgain();
    await vi.waitFor(() => {
      expect(accounts.accounts.value).toEqual(SIGNED_IN);
    });
    await readAccountsAgain(app.data.queryClient);

    expect(fetchAccounts).toHaveBeenCalledTimes(3);
  });

  it('logs out of Claude Code, busy while the main process asks to confirm, and shows the accounts it answers', async () => {
    const { call: logOutOfClaudeCode, answers } = answerWhenTold<[], AccountsSummary>();
    const { accounts } = await setUp({ fetchAccounts: () => Promise.resolve(SIGNED_IN), logOutOfClaudeCode });
    await vi.waitFor(() => {
      expect(accounts.accounts.value).toEqual(SIGNED_IN);
    });

    accounts.logOut();
    await vi.waitUntil(() => answers.length === 1);
    const whileLoggingOut = readState(accounts);
    answers[0]?.resolve(SIGNED_OUT);

    await vi.waitFor(() => {
      expect(readState(accounts)).toEqual({ accounts: SIGNED_OUT, error: null, isLoggingOut: false });
    });
    expect(whileLoggingOut).toEqual({ accounts: SIGNED_IN, error: null, isLoggingOut: true });
  });

  it('says why the log-out failed until the next read of the accounts ends, not when another change writes them or another read ends', async () => {
    const fetchAccounts = vi
      .fn<() => Promise<AccountsSummary>>()
      .mockResolvedValueOnce(SIGNED_IN)
      .mockImplementationOnce(() => new Promise(() => undefined));
    const { app, accounts } = await setUp({ fetchAccounts, logOutOfClaudeCode: () => Promise.reject(LOG_OUT_FAILURE) });
    await vi.waitFor(() => {
      expect(accounts.accounts.value).toEqual(SIGNED_IN);
    });
    accounts.logOut();
    await vi.waitFor(() => {
      expect(accounts.error.value).toBe(LOG_OUT_FAILURE);
    });

    app.data.queryClient.setQueryData(accountsQuery(app.data.settings).queryKey, SIGNED_OUT);
    const afterWrite = accounts.error.value;
    await app.data.queryClient.query({ queryKey: ['settings', 'other'], queryFn: () => Promise.resolve('read') });
    const afterOtherRead = accounts.error.value;
    accounts.readAgain();
    await vi.waitUntil(() => fetchAccounts.mock.calls.length === 2);
    const whileReading = accounts.error.value;

    expect({ afterWrite, afterOtherRead, whileReading }).toEqual({
      afterWrite: LOG_OUT_FAILURE,
      afterOtherRead: LOG_OUT_FAILURE,
      whileReading: LOG_OUT_FAILURE,
    });
  });

  it.each([
    { read: 'succeeds', answer: () => Promise.resolve(SIGNED_IN), error: null },
    { read: 'fails', answer: () => Promise.reject(READ_FAILURE), error: READ_FAILURE },
  ])('forgets why the log-out failed once the next read $read', async ({ answer, error }) => {
    const fetchAccounts = vi.fn<() => Promise<AccountsSummary>>().mockResolvedValueOnce(SIGNED_IN).mockImplementationOnce(answer);
    const { accounts } = await setUp({ fetchAccounts, logOutOfClaudeCode: () => Promise.reject(LOG_OUT_FAILURE) });
    await vi.waitFor(() => {
      expect(accounts.accounts.value).toEqual(SIGNED_IN);
    });
    accounts.logOut();
    await vi.waitFor(() => {
      expect(accounts.error.value).toBe(LOG_OUT_FAILURE);
    });

    accounts.readAgain();

    await vi.waitFor(() => {
      expect(fetchAccounts).toHaveBeenCalledTimes(2);
      expect(accounts.error.value).toBe(error);
    });
  });

  it('shows what the log-out answers, not what a read that started before it answers later', async () => {
    const { call: fetchAccounts, answers: reads } = answerWhenTold<[], AccountsSummary>();
    const { call: logOutOfClaudeCode, answers: logOuts } = answerWhenTold<[], AccountsSummary>();
    const { accounts } = await setUp({ fetchAccounts, logOutOfClaudeCode });
    reads[0]?.resolve(SIGNED_IN);
    await vi.waitFor(() => {
      expect(accounts.accounts.value).toEqual(SIGNED_IN);
    });
    accounts.readAgain();
    await vi.waitUntil(() => reads.length === 2);

    accounts.logOut();
    await vi.waitUntil(() => logOuts.length === 1);
    const whileLoggingOut = readState(accounts);
    logOuts[0]?.resolve(SIGNED_OUT);
    await vi.waitFor(() => {
      expect(accounts.isLoggingOut.value).toBe(false);
    });
    reads[1]?.resolve(SIGNED_IN);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect({ whileLoggingOut, afterwards: readState(accounts) }).toEqual({
      whileLoggingOut: { accounts: SIGNED_IN, error: null, isLoggingOut: true },
      afterwards: { accounts: SIGNED_OUT, error: null, isLoggingOut: false },
    });
  });

  it('keeps why the log-out failed when a read that started before it ends', async () => {
    const { call: fetchAccounts, answers: reads } = answerWhenTold<[], AccountsSummary>();
    const { accounts } = await setUp({ fetchAccounts, logOutOfClaudeCode: () => Promise.reject(LOG_OUT_FAILURE) });
    reads[0]?.resolve(SIGNED_IN);
    await vi.waitFor(() => {
      expect(accounts.accounts.value).toEqual(SIGNED_IN);
    });
    accounts.readAgain();
    await vi.waitUntil(() => reads.length === 2);

    accounts.logOut();
    await vi.waitFor(() => {
      expect(accounts.error.value).toBe(LOG_OUT_FAILURE);
    });
    reads[1]?.resolve(SIGNED_OUT);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(accounts.error.value).toBe(LOG_OUT_FAILURE);
  });

  it('forgets why the last log-out failed as the user logs out again', async () => {
    const logOutOfClaudeCode = vi
      .fn<() => Promise<AccountsSummary>>()
      .mockRejectedValueOnce(LOG_OUT_FAILURE)
      .mockImplementationOnce(() => new Promise(() => undefined));
    const { accounts } = await setUp({ fetchAccounts: () => Promise.resolve(SIGNED_IN), logOutOfClaudeCode });
    await vi.waitFor(() => {
      expect(accounts.accounts.value).toEqual(SIGNED_IN);
    });
    accounts.logOut();
    await vi.waitFor(() => {
      expect(accounts.error.value).toBe(LOG_OUT_FAILURE);
    });

    accounts.logOut();

    await vi.waitFor(() => {
      expect(readState(accounts)).toEqual({ accounts: SIGNED_IN, error: null, isLoggingOut: true });
    });
  });

  it('stops following the cache when its screen goes', async () => {
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchAccounts: () => Promise.resolve(SIGNED_IN) }) });
    const queryCache = app.data.queryClient.getQueryCache();
    const subscribe = queryCache.subscribe.bind(queryCache);
    const isUnsubscribed: boolean[] = [];
    vi.spyOn(queryCache, 'subscribe').mockImplementation((listener) => {
      const index = isUnsubscribed.push(false) - 1;
      const unsubscribe = subscribe(listener);
      return () => {
        isUnsubscribed[index] = true;
        unsubscribe();
      };
    });
    const { mounted } = await app.mountScreen(
      defineComponent(() => {
        useAccounts();
        return () => null;
      }),
      {},
    );
    const whileShown = [...isUnsubscribed];

    mounted.unmount();
    await nextTick();

    expect({ whileShown, afterwards: isUnsubscribed }).toEqual({ whileShown: [false], afterwards: [true] });
  });
});
