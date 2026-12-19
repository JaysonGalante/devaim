import { QueryClient, type QueryKey, useQuery } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { modelsQuery, reviewsQuery, sessionHistoryQuery } from '#renderer/agents/index.ts';
import { projectsQuery } from '#renderer/projects/index.ts';
import { INVOKE_METHODS, type InvokeApi, type SessionSummary, type TerminalStartRequest } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { type TerminalData, startTerminal } from './queries.ts';

const started = { sessionId: 'project-1:agent', launchId: 3, replay: '$ ' };

function setUpTerminals(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient();
  const data: TerminalData = { queryClient, terminals: devaim };
  const keys: Record<string, QueryKey> = {
    sessions: sessionHistoryQuery(devaim).queryKey,
    models: modelsQuery(devaim).queryKey,
    reviews: reviewsQuery(devaim, 'project-1').queryKey,
    projects: projectsQuery(devaim).queryKey,
  };
  for (const [name, key] of Object.entries(keys)) queryClient.setQueryData(key, { seeded: name });
  const listStale = () =>
    Object.entries(keys)
      .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
      .map(([name]) => name)
      .sort();
  return { devaim, queryClient, data, listStale };
}

function listCalledMethods(devaim: FakeDevaim): string[] {
  return INVOKE_METHODS.filter((method) => devaim[method].mock.calls.length > 0);
}

function request(kind: string): TerminalStartRequest {
  return { projectId: kind.includes('install') ? null : 'project-1', kind, cols: 80, rows: 24 };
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

const AGENT_KINDS = ['agent', 'review:functional-review'];
const OTHER_KINDS = ['shell', 'setup', 'claude-install', 'mcp-auth:github'];

describe('starting a terminal', () => {
  it.each([...AGENT_KINDS.map((kind) => ({ kind, stale: ['models', 'sessions'] })), ...OTHER_KINDS.map((kind) => ({ kind, stale: [] }))])(
    'returns what startTerminal answers, and marks the history and the models stale when it starts an agent, with no other call: $kind',
    async ({ kind, stale }) => {
      const { devaim, data, listStale } = setUpTerminals({ startTerminal: () => Promise.resolve(started) });

      const result = await startTerminal(data, request(kind));

      expect(result).toEqual(started);
      expect(devaim.startTerminal).toHaveBeenCalledWith(request(kind));
      expect(listStale()).toEqual(stale);
      expect(listCalledMethods(devaim)).toEqual(['startTerminal']);
    },
  );

  it.each([...AGENT_KINDS.map((kind) => ({ kind, stale: ['models', 'sessions'] })), ...OTHER_KINDS.map((kind) => ({ kind, stale: [] }))])(
    'marks the history and the models stale when starting an agent fails, and fails the same way: $kind',
    async ({ kind, stale }) => {
      const { data, listStale } = setUpTerminals({ startTerminal: () => Promise.reject(new Error('No model can be used')) });

      await expect(startTerminal(data, request(kind))).rejects.toThrow('No model can be used');

      expect(listStale()).toEqual(stale);
    },
  );

  it.each([
    { start: 'succeeds', call: () => Promise.resolve(started) },
    { start: 'fails', call: () => Promise.reject(new Error('No model can be used')) },
  ])('has a screen showing the models read them again before starting an agent $start', async ({ call }) => {
    const listModels = vi
      .fn()
      .mockResolvedValueOnce({ read: 'first' })
      .mockImplementationOnce(answerLater({ read: 'second' }));
    const { devaim, queryClient, data } = setUpTerminals({ startTerminal: call, listModels });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(modelsQuery(devaim), queryClient));
    try {
      await vi.waitUntil(() => shown?.isSuccess.value);

      await startTerminal(data, request('agent')).catch(() => null);

      expect(listModels).toHaveBeenCalledTimes(2);
      expect(shown?.data.value).toEqual({ read: 'second' });
    } finally {
      screen.stop();
    }
  });

  // Only the History reads the history, each time it is shown: starting an agent waits for no `opencode session list`,
  // even while the History stays mounted, hidden, after it was shown.
  it.each([
    { start: 'succeeds', call: () => Promise.resolve(started) },
    { start: 'fails', call: () => Promise.reject(new Error('No model can be used')) },
  ])('leaves a screen showing the history stale, unread, when starting an agent $start', async ({ call }) => {
    const { call: listSessionHistory, answers } = answerWhenTold<[], SessionSummary[]>();
    const { devaim, queryClient, data } = setUpTerminals({ startTerminal: call, listSessionHistory });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(sessionHistoryQuery(devaim), queryClient));
    try {
      answers[0]?.resolve([]);
      await vi.waitUntil(() => shown?.isSuccess.value);

      await startTerminal(data, request('agent')).catch(() => null);

      expect({ reads: listSessionHistory.mock.calls.length, isStale: shown?.isStale.value }).toEqual({ reads: 1, isStale: true });
    } finally {
      screen.stop();
    }
  });
});
