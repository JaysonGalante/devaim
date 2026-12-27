import { describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick } from 'vue';
import type { ClaudeSubscriptionSetup } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateClaudeSubscription } from '#test-support/generators/model-providers.ts';
import { type ScreenApp, createScreenApp } from '#test-support/screen-app.ts';
import { claudeSubscriptionQuery, modelProvidersQuery, readModelProvidersAgain } from './queries.ts';
import { useClaudeSubscription } from './use-claude-subscription.ts';

const OFFERED = generateClaudeSubscription();
const CONNECTED = generateClaudeSubscription({
  state: 'connected',
  canDisconnect: true,
  steps: OFFERED.steps.map((step) => ({ ...step, isDone: true, isActionOffered: false })),
});
const PROBLEM = text('errors.claudeSubscription.modelsTimeout');

function createPlanApp(calls: Parameters<typeof createFakeDevaim>[0] = {}): ScreenApp {
  return createScreenApp({
    devaim: createFakeDevaim({
      fetchClaudeSubscription: () => Promise.resolve(OFFERED),
      listModelProviders: () => new Promise(() => undefined),
      listModels: () => new Promise(() => undefined),
      ...calls,
    }),
  });
}

async function mountPlan(app: ScreenApp, onChanged = vi.fn()) {
  const plan = await app.mountComposable(() => useClaudeSubscription({ onChanged }));
  await vi.waitFor(() => {
    expect(plan.setup.value).toBeDefined();
  });
  return { plan, onChanged };
}

function readPlan(plan: ReturnType<typeof useClaudeSubscription>) {
  return {
    isConnecting: plan.isConnecting.value,
    error: plan.error.value,
    failures: plan.failures.value,
    status: plan.status.value,
    statusCount: plan.statusCount.value,
  };
}

function readCachedPlan(app: ScreenApp): ClaudeSubscriptionSetup | undefined {
  return app.data.queryClient.getQueryData(claudeSubscriptionQuery(app.data.agents).queryKey);
}

describe('useClaudeSubscription', () => {
  it('gives the plan, read once, and the problem it records as the error', async () => {
    const app = createPlanApp({ fetchClaudeSubscription: () => Promise.resolve({ ...OFFERED, connectProblem: PROBLEM }) });

    const { plan } = await mountPlan(app);

    expect({ ...readPlan(plan), reads: app.devaim.fetchClaudeSubscription.mock.calls.length }).toEqual({
      isConnecting: false,
      error: PROBLEM,
      failures: 0,
      status: null,
      statusCount: 0,
      reads: 1,
    });
  });

  it('gives why the last read failed', async () => {
    const failure = new Error('claude crashed');
    const app = createPlanApp({ fetchClaudeSubscription: () => Promise.reject(failure) });

    const plan = await app.mountComposable(() => useClaudeSubscription({ onChanged: vi.fn() }));

    await vi.waitFor(() => {
      expect(plan.readError.value).toBe(failure);
    });
  });

  it('connects: says it connects, hides the problem meanwhile, then says it is connected, writes the plan and tells', async () => {
    const { call, answers } = answerWhenTold<[], ClaudeSubscriptionSetup>();
    const app = createPlanApp({
      connectClaudeSubscription: call,
      fetchClaudeSubscription: () => Promise.resolve({ ...OFFERED, connectProblem: PROBLEM }),
    });
    const { plan, onChanged } = await mountPlan(app);

    const connection = plan.connect();
    const whileConnecting = { ...readPlan(plan), changed: onChanged.mock.calls.length };
    answers[0]?.resolve(CONNECTED);
    await connection;

    expect({ whileConnecting, after: readPlan(plan), changed: onChanged.mock.calls.length, cached: readCachedPlan(app) }).toEqual({
      whileConnecting: {
        isConnecting: true,
        error: null,
        failures: 0,
        status: text('settings.providers.connectingClaude'),
        statusCount: 1,
        changed: 0,
      },
      after: { isConnecting: false, error: null, failures: 0, status: text('common.connected'), statusCount: 2 },
      changed: 1,
      cached: CONNECTED,
    });
  });

  it('forgets why a connection failed once the next one works', async () => {
    const failure = new Error('OpenCode stopped');
    const connectClaudeSubscription = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue(CONNECTED);
    const app = createPlanApp({ connectClaudeSubscription });
    const { plan } = await mountPlan(app);
    await plan.connect();
    const afterFailure = plan.error.value;

    await plan.connect();

    expect({ afterFailure, error: plan.error.value }).toEqual({ afterFailure: failure, error: null });
  });

  it('connects once at a time', async () => {
    const { call, answers } = answerWhenTold<[], ClaudeSubscriptionSetup>();
    const app = createPlanApp({ connectClaudeSubscription: call });
    const { plan } = await mountPlan(app);

    const first = plan.connect();
    await plan.connect();
    answers[0]?.resolve(CONNECTED);
    await first;

    expect(app.devaim.connectClaudeSubscription).toHaveBeenCalledOnce();
  });

  it('says why a connection failed until the plan is read again after it, empties the status line, and tells nothing', async () => {
    const failure = new UserFacingError('errors.claudeSubscription.claudeCodeSignedOut');
    const fetchClaudeSubscription = vi.fn().mockResolvedValue({ ...OFFERED, connectProblem: PROBLEM });
    const app = createPlanApp({ connectClaudeSubscription: () => Promise.reject(failure), fetchClaudeSubscription });
    const { plan, onChanged } = await mountPlan(app);

    await plan.connect();
    // The failure has the plan read again before it ends: the reason stays.
    const afterFailure = { ...readPlan(plan), hasFailed: plan.hasFailed.value, reads: fetchClaudeSubscription.mock.calls.length };
    await readModelProvidersAgain(app.data.queryClient);

    expect({
      afterFailure,
      afterRead: { error: plan.error.value, hasFailed: plan.hasFailed.value },
      changed: onChanged.mock.calls.length,
    }).toEqual({
      afterFailure: { isConnecting: false, error: failure, failures: 1, status: null, statusCount: 2, hasFailed: true, reads: 2 },
      afterRead: { error: PROBLEM, hasFailed: false },
      changed: 0,
    });
  });

  it('waits for the plan to be read again before it says why a connection failed, so that this read leaves the reason', async () => {
    const failure = new Error('OpenCode stopped');
    const { call, answers } = answerWhenTold<[], ClaudeSubscriptionSetup>();
    const fetchClaudeSubscription = vi.fn().mockResolvedValueOnce(OFFERED).mockImplementation(call);
    const app = createPlanApp({ connectClaudeSubscription: () => Promise.reject(failure), fetchClaudeSubscription });
    const { plan } = await mountPlan(app);

    const connection = plan.connect();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    const whileRead = plan.error.value;
    answers[0]?.resolve(OFFERED);
    await connection;
    await nextTick();

    expect({ whileRead, error: plan.error.value }).toEqual({ whileRead: null, error: failure });
  });

  it('follows a connection the main process runs, once, as if the user pressed Connect', async () => {
    const { call, answers } = answerWhenTold<[], ClaudeSubscriptionSetup>();
    const fetchClaudeSubscription = vi.fn().mockResolvedValue({ ...OFFERED, isConnecting: true });
    const app = createPlanApp({ connectClaudeSubscription: call, fetchClaudeSubscription });
    const onChanged = vi.fn();
    const plan = await app.mountComposable(() => useClaudeSubscription({ onChanged }));

    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    await readModelProvidersAgain(app.data.queryClient);
    const whileConnecting = { isConnecting: plan.isConnecting.value, status: plan.status.value, calls: answers.length };
    answers[0]?.resolve(CONNECTED);

    await vi.waitFor(() => {
      expect(onChanged).toHaveBeenCalledOnce();
    });
    expect({ whileConnecting, status: plan.status.value, calls: app.devaim.connectClaudeSubscription.mock.calls.length }).toEqual({
      whileConnecting: { isConnecting: true, status: text('settings.providers.connectingClaude'), calls: 1 },
      status: text('common.connected'),
      calls: 1,
    });
  });

  it('follows again a connection the main process still runs when the plan is read again after one that failed', async () => {
    const failure = new Error('OpenCode stopped');
    const connectClaudeSubscription = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue(CONNECTED);
    const fetchClaudeSubscription = vi.fn().mockResolvedValue({ ...OFFERED, isConnecting: true });
    const app = createPlanApp({ connectClaudeSubscription, fetchClaudeSubscription });
    const onChanged = vi.fn();
    const plan = await app.mountComposable(() => useClaudeSubscription({ onChanged }));
    await vi.waitFor(() => {
      expect(plan.error.value).toBe(failure);
    });
    const afterFailure = { calls: connectClaudeSubscription.mock.calls.length, isConnecting: plan.isConnecting.value };

    await readModelProvidersAgain(app.data.queryClient);

    await vi.waitFor(() => {
      expect(onChanged).toHaveBeenCalledOnce();
    });
    expect({ afterFailure, calls: connectClaudeSubscription.mock.calls.length }).toEqual({
      afterFailure: { calls: 1, isConnecting: false },
      calls: 2,
    });
  });

  it('follows no connection while Connect is not offered, as the old card, which pressed the button it drew', async () => {
    const signedOut = generateClaudeSubscription({
      isConnecting: true,
      plan: null,
      steps: OFFERED.steps.map((step) => ({ ...step, isDone: step.kind === 'install', isActionOffered: step.kind === 'sign-in' })),
    });
    const app = createPlanApp({
      connectClaudeSubscription: () => Promise.resolve(CONNECTED),
      fetchClaudeSubscription: () => Promise.resolve(signedOut),
    });

    const { plan } = await mountPlan(app);
    await readModelProvidersAgain(app.data.queryClient);

    expect({ isConnecting: plan.isConnecting.value, calls: app.devaim.connectClaudeSubscription.mock.calls.length }).toEqual({
      isConnecting: false,
      calls: 0,
    });
  });

  it('follows a connection the plan already holds as the screen mounts', async () => {
    const { call, answers } = answerWhenTold<[], ClaudeSubscriptionSetup>();
    const app = createPlanApp({ connectClaudeSubscription: call, fetchClaudeSubscription: () => new Promise(() => undefined) });
    app.data.queryClient.setQueryData(claudeSubscriptionQuery(app.data.agents).queryKey, { ...OFFERED, isConnecting: true });

    const plan = await app.mountComposable(() => useClaudeSubscription({ onChanged: vi.fn() }));

    expect({ isConnecting: plan.isConnecting.value, calls: answers.length }).toEqual({ isConnecting: true, calls: 1 });
  });

  it('keeps why a change failed while another data is read, such as the providers', async () => {
    const failure = new Error('OpenCode did not answer');
    const app = createPlanApp({
      disconnectClaudeSubscription: () => Promise.reject(failure),
      fetchClaudeSubscription: () => Promise.resolve(CONNECTED),
      listModelProviders: () => Promise.resolve({ providers: [], warning: null }),
    });
    const { plan } = await mountPlan(app);
    await plan.disconnect();

    await app.data.queryClient.query({
      queryKey: modelProvidersQuery(app.data.agents).queryKey,
      queryFn: () => app.devaim.listModelProviders(),
    });

    expect(plan.error.value).toBe(failure);
  });

  it('stops following the cache when its screen goes', async () => {
    const app = createPlanApp();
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
        useClaudeSubscription({ onChanged: vi.fn() });
        return () => null;
      }),
      {},
    );
    const whileShown = [...isUnsubscribed];

    mounted.unmount();
    await nextTick();

    expect({ whileShown, afterwards: isUnsubscribed }).toEqual({ whileShown: [false], afterwards: [true] });
  });

  describe('Disconnect', () => {
    it('says it is disconnected, writes the plan and tells, once the user confirmed', async () => {
      const app = createPlanApp({
        disconnectClaudeSubscription: () => Promise.resolve(OFFERED),
        fetchClaudeSubscription: () => Promise.resolve(CONNECTED),
      });
      const { plan, onChanged } = await mountPlan(app);

      await plan.disconnect();

      expect({ ...readPlan(plan), changed: onChanged.mock.calls.length, cached: readCachedPlan(app) }).toEqual({
        isConnecting: false,
        error: null,
        failures: 0,
        status: text('settings.providers.disconnected'),
        statusCount: 1,
        changed: 1,
        cached: OFFERED,
      });
    });

    it('says nothing and tells nothing when the user kept the connection', async () => {
      const app = createPlanApp({
        disconnectClaudeSubscription: () => Promise.resolve(CONNECTED),
        fetchClaudeSubscription: () => Promise.resolve(CONNECTED),
      });
      const { plan, onChanged } = await mountPlan(app);

      await plan.disconnect();

      expect({ ...readPlan(plan), changed: onChanged.mock.calls.length }).toEqual({
        isConnecting: false,
        error: null,
        failures: 0,
        status: null,
        statusCount: 0,
        changed: 0,
      });
    });

    it('runs once at a time, and again once it ended', async () => {
      const { call, answers } = answerWhenTold<[], ClaudeSubscriptionSetup>();
      const app = createPlanApp({ disconnectClaudeSubscription: call, fetchClaudeSubscription: () => Promise.resolve(CONNECTED) });
      const { plan } = await mountPlan(app);

      const first = plan.disconnect();
      await plan.disconnect();
      const whileDisconnecting = { isDisconnecting: plan.isDisconnecting.value, calls: answers.length };
      answers[0]?.reject(new Error('OpenCode did not answer'));
      await first;
      const isDisconnectingOnceFailed = plan.isDisconnecting.value;
      void plan.disconnect();

      expect({ whileDisconnecting, isDisconnectingOnceFailed, calls: answers.length }).toEqual({
        whileDisconnecting: { isDisconnecting: true, calls: 1 },
        isDisconnectingOnceFailed: false,
        calls: 2,
      });
    });

    it('says why it failed, each time, until the plan is read again', async () => {
      const failure = new Error('OpenCode did not answer');
      const app = createPlanApp({
        disconnectClaudeSubscription: () => Promise.reject(failure),
        fetchClaudeSubscription: () => Promise.resolve(CONNECTED),
      });
      const { plan, onChanged } = await mountPlan(app);

      await plan.disconnect();
      await plan.disconnect();
      const afterFailures = readPlan(plan);
      await readModelProvidersAgain(app.data.queryClient);

      expect({ afterFailures, afterRead: plan.error.value, changed: onChanged.mock.calls.length }).toEqual({
        afterFailures: { isConnecting: false, error: failure, failures: 2, status: null, statusCount: 0 },
        afterRead: null,
        changed: 0,
      });
    });

    it('keeps why it failed when the user then keeps the connection, which writes the plan but reads nothing', async () => {
      const failure = new Error('OpenCode did not answer');
      const disconnectClaudeSubscription = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue(CONNECTED);
      const app = createPlanApp({ disconnectClaudeSubscription, fetchClaudeSubscription: () => Promise.resolve(CONNECTED) });
      const { plan } = await mountPlan(app);
      await plan.disconnect();

      await plan.disconnect();

      expect({ error: plan.error.value, calls: disconnectClaudeSubscription.mock.calls.length }).toEqual({ error: failure, calls: 2 });
    });

    it('forgets why a connection failed once the agents are disconnected', async () => {
      const failure = new Error('OpenCode stopped');
      const app = createPlanApp({
        connectClaudeSubscription: () => Promise.reject(failure),
        disconnectClaudeSubscription: () => Promise.resolve(OFFERED),
        fetchClaudeSubscription: () => Promise.resolve(CONNECTED),
      });
      const { plan } = await mountPlan(app);
      await plan.connect();

      await plan.disconnect();

      expect(plan.error.value).toBeNull();
    });
  });
});
