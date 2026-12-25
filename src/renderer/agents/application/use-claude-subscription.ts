import { hashKey, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, onScopeDispose, shallowRef, watch } from 'vue';
import type { ClaudeSubscriptionSetup } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { isConnectionToFollow } from '../domain/model-providers.ts';
import { AGENT_GATEWAY } from './ports.ts';
import { claudeSubscriptionQuery, connectClaudeSubscription, disconnectClaudeSubscription } from './queries.ts';

export interface ClaudeSubscription {
  // The Claude plan, live, and why its last read failed. Undefined until the first read answers.
  readonly setup: Readonly<Ref<ClaudeSubscriptionSetup | undefined>>;
  readonly readError: Readonly<Ref<Error | null>>;
  // Whether the card connects the agents to the plan, from Connect or from a connection the main process runs.
  readonly isConnecting: Readonly<Ref<boolean>>;
  // Whether Disconnect runs, from the question of the main process on.
  readonly isDisconnecting: Readonly<Ref<boolean>>;
  // Why the last connection or disconnection failed, until the plan is read again, then the problem the plan records.
  // Null while the card connects.
  readonly error: Readonly<Ref<unknown>>;
  // Whether the last change failed, until the plan is read again: error is then its reason, not the recorded problem.
  readonly hasFailed: Readonly<Ref<boolean>>;
  // How many changes failed, so that a screen reader says each failure, even in the same words.
  readonly failures: Readonly<Ref<number>>;
  // What the status line under the card says to screen readers, and how many times it said something.
  readonly status: Readonly<Ref<Text | null>>;
  readonly statusCount: Readonly<Ref<number>>;
  readonly connect: () => Promise<void>;
  readonly disconnect: () => Promise<void>;
}

// The Claude plan of Settings → Model providers, which the settings view reads again each time it shows the section,
// and its connection to the agents, as the old card made it. Connect says that it connects, then that it is connected.
// The card follows a connection the main process already runs, as when the user comes back to the section, as if the
// user pressed Connect. Disconnect asks the main process, which asks the user to confirm. onChanged runs once the
// agents are connected or disconnected, such as to give the focus to the card and to tell the screens of the old
// window, which list the models apart from the cache.
export function useClaudeSubscription({ onChanged }: { onChanged: () => void }): ClaudeSubscription {
  const agents = inject(AGENT_GATEWAY);
  if (!agents) throw new Error('The agents gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const data = { queryClient, agents };
  const query = claudeSubscriptionQuery(agents);
  // The plan holds a message key: TypeScript gives up on useQuery() of its query options (TS2590), not on the same
  // options written out.
  const {
    data: setup,
    error: readError,
    dataUpdatedAt,
  } = useQuery({ queryKey: query.queryKey, queryFn: () => agents.fetchClaudeSubscription() });
  const isConnecting = shallowRef(false);
  const isDisconnecting = shallowRef(false);
  const failure = shallowRef<unknown>(null);
  const failures = shallowRef(0);
  const status = shallowRef<Text | null>(null);
  const statusCount = shallowRef(0);

  // A change that fails reads the plan again before it ends: the reason shows until the next read ends, as the old
  // card was drawn again only by the next read. A connection or a disconnection that works writes the plan, which is no
  // read.
  const queryHash = hashKey(query.queryKey);
  onScopeDispose(
    queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.query.queryHash !== queryHash) return;
      const isReadEnd = (event.action.type === 'success' && event.action.manual !== true) || event.action.type === 'error';
      if (isReadEnd) failure.value = null;
    }),
  );

  function say(message: Text | null): void {
    status.value = message;
    statusCount.value += 1;
  }

  function fail(error: unknown): void {
    failure.value = error;
    failures.value += 1;
  }

  async function connect(): Promise<void> {
    if (isConnecting.value) return;
    isConnecting.value = true;
    failure.value = null;
    say(text('settings.providers.connectingClaude'));
    try {
      await connectClaudeSubscription(data);
      say(text('common.connected'));
      onChanged();
    } catch (error) {
      say(null);
      fail(error);
    } finally {
      isConnecting.value = false;
    }
  }

  // Each read or write of the plan: a connection that the main process runs, and the card does not follow yet.
  watch(
    dataUpdatedAt,
    () => {
      if (setup.value && isConnectionToFollow(setup.value) && !isConnecting.value) void connect();
    },
    { immediate: true },
  );

  return {
    setup,
    readError,
    isConnecting,
    isDisconnecting,
    error: computed(() => (isConnecting.value ? null : (failure.value ?? setup.value?.connectProblem ?? null))),
    hasFailed: computed(() => failure.value !== null),
    failures,
    status,
    statusCount,
    connect,
    disconnect: async () => {
      if (isDisconnecting.value) return;
      isDisconnecting.value = true;
      try {
        const answer = await disconnectClaudeSubscription(data);
        // The user did not confirm: the agents stay connected.
        if (answer.canDisconnect) return;
        failure.value = null;
        say(text('settings.providers.disconnected'));
        onChanged();
      } catch (error) {
        fail(error);
      } finally {
        isDisconnecting.value = false;
      }
    },
  };
}
