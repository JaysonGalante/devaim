import { hashKey, useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, onScopeDispose, shallowRef } from 'vue';
import type { AccountsSummary } from '#shared/contract';
import { SETTINGS_GATEWAY } from './ports.ts';
import { accountsQuery, logOutOfClaudeCode, readAccountsAgain } from './queries.ts';

export interface Accounts {
  // The accounts as last read or written. Undefined until the first read answers.
  readonly accounts: Readonly<Ref<AccountsSummary | undefined>>;
  // Why the last read failed, until a read succeeds, or why the last log-out failed, until the next read ends.
  readonly error: Readonly<Ref<Error | null>>;
  readonly isLoggingOut: Readonly<Ref<boolean>>;
  // Logs out of Claude Code once the user confirms it: the main process asks.
  readonly logOut: () => void;
  // Reads the accounts again, such as once a sign-in ends.
  readonly readAgain: () => void;
}

// The accounts that devaim and its agents use, which the main process reads from the tools and the services they are
// for: the settings view reads them again each time it shows Settings → Accounts.
export function useAccounts(): Accounts {
  const settings = inject(SETTINGS_GATEWAY);
  if (!settings) throw new Error('The settings gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const query = accountsQuery(settings);
  const { data: accounts, error: readError } = useQuery(query);
  // A log-out that fails shows why until the next read ends, as the old section did: a read, not a write, as a log-out
  // that succeeds writes the accounts it returns.
  const logOutError = shallowRef<Error | null>(null);
  const queryHash = hashKey(query.queryKey);
  onScopeDispose(
    queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.query.queryHash !== queryHash) return;
      const isReadEnd = (event.action.type === 'success' && event.action.manual !== true) || event.action.type === 'error';
      if (isReadEnd) logOutError.value = null;
    }),
  );
  const { mutate, isPending: isLoggingOut } = useMutation<AccountsSummary>({
    mutationFn: () => logOutOfClaudeCode({ queryClient, settings }),
    // A read that started before the log-out would answer with the accounts before it: the log-out drops it, as the
    // old section showed the answer of its last call only. So the next read to end starts after the log-out.
    onMutate: async () => {
      logOutError.value = null;
      await queryClient.cancelQueries({ queryKey: query.queryKey, exact: true });
    },
    onError: (error) => {
      logOutError.value = error;
    },
  });

  return {
    accounts,
    error: computed(() => logOutError.value ?? readError.value),
    isLoggingOut,
    logOut: () => {
      mutate();
    },
    readAgain: () => {
      void readAccountsAgain(queryClient);
    },
  };
}
