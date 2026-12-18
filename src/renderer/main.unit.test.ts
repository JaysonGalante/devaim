import { onlineManager } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inject } from 'vue';
import { createMemoryHistory } from 'vue-router';
import { EVENT_NAMES, INVOKE_METHODS, buildEventSubscriberName } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { AGENT_GATEWAY, modelsQuery } from './agents/index.ts';
import type { AppErrorRecord } from './app/error-handler.ts';
import { ISSUE_GATEWAY } from './issues/index.ts';
import { createGateways, mountRendererApp } from './main.ts';
import { PROJECT_GATEWAY, devaimFileQuery, projectsQuery, readDevaimFile } from './projects/index.ts';
import { SETTINGS_GATEWAY, settingsQuery, writeSettings } from './settings/index.ts';
import { useText } from './shared/i18n/index.ts';

function mountWithFakeDevaim(devaim = createFakeDevaim()) {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const instance = mountRendererApp(target, { language: 'en', history: createMemoryHistory(), gateways: createGateways(devaim) });
  return {
    ...instance,
    unmount: () => {
      instance.app.unmount();
      target.remove();
    },
  };
}

// Each call answers with its name and the arguments it got, so a test sees which method of window.devaim ran, and how.
function createEchoingDevaim() {
  const echo =
    (method: string) =>
    (...args: unknown[]) =>
      Promise.resolve({ method, args });
  return createFakeDevaim(Object.fromEntries(INVOKE_METHODS.map((method) => [method, echo(method)])));
}

afterEach(() => {
  onlineManager.setOnline(true);
});

describe('mountRendererApp', () => {
  it('installs Pinia, Vue Router, Vue Query, the global error handler and the texts in the window language', async () => {
    const reported: AppErrorRecord[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const target = document.createElement('div');
    document.body.appendChild(target);

    const { app, pinia, router, data } = mountRendererApp(target, {
      language: 'fr',
      history: createMemoryHistory(),
      gateways: createGateways(createFakeDevaim()),
      onError: (record) => {
        reported.push(record);
      },
    });
    try {
      await router.isReady();
      app.config.errorHandler?.(new UserFacingError('errors.unexpected', { message: 'test' }), null, 'mount');

      expect(target.innerHTML).toBe('<!---->');
      expect(pinia.state.value).toEqual({});
      expect(router.currentRoute.value.name).toBe('root');
      expect(data.queryClient.getDefaultOptions()).toMatchObject({
        queries: { networkMode: 'always', retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false },
        mutations: { networkMode: 'always' },
      });
      expect(reported).toHaveLength(1);
      expect(app.runWithContext(() => useText())(text('common.cancel'))).toBe('Annuler');
    } finally {
      app.unmount();
      target.remove();
    }
  });

  it('gives the components the gateway of each context, the same the old window uses', () => {
    const { app, data, unmount } = mountWithFakeDevaim();
    try {
      const provided = app.runWithContext(() => ({
        settings: inject(SETTINGS_GATEWAY),
        projects: inject(PROJECT_GATEWAY),
        issues: inject(ISSUE_GATEWAY),
        agents: inject(AGENT_GATEWAY),
      }));

      expect(provided.settings).toBe(data.settings);
      expect(provided.projects).toBe(data.projects);
      expect(provided.issues).toBe(data.issues);
      expect(provided.agents).toBe(data.agents);
    } finally {
      unmount();
    }
  });

  it('writes the events of the main process to the cache, until the app is unmounted', () => {
    const devaim = createFakeDevaim();
    const { data, unmount } = mountWithFakeDevaim(devaim);
    const settings = generateSettings({ theme: 'dark' });
    const connectedEvents = ['settingsUpdated', 'projectUpdated', 'devaimFileChanged'] as const;
    const listenersWhileMounted = connectedEvents.map((event) => devaim.countListeners(event));

    devaim.emit('settingsUpdated', settings);
    devaim.emit('devaimFileChanged', { projectId: 'project-1', fileName: 'issue.md', content: '# The issue' });
    unmount();

    expect(listenersWhileMounted).toEqual([1, 1, 1]);
    expect(data.queryClient.getQueryData(settingsQuery(data.settings).queryKey)).toEqual(settings);
    expect(data.queryClient.getQueryData(devaimFileQuery(data.projects, 'project-1', 'issue.md').queryKey)).toBe('# The issue');
    expect(EVENT_NAMES.map((event) => devaim.countListeners(event))).toEqual(EVENT_NAMES.map(() => 0));
  });

  it('marks stale the agents data that a change of the settings changes, until the app is unmounted', () => {
    const { data, unmount } = mountWithFakeDevaim();
    const settings = writeSettings(data.queryClient, generateSettings());
    const modelsKey = modelsQuery(data.agents).queryKey;
    const isModelsStale = () => data.queryClient.getQueryState(modelsKey)?.isInvalidated;
    data.queryClient.setQueryData(modelsKey, {
      models: [],
      areModelsListed: true,
      disabledProviderIds: [],
      providerLabels: {},
      areFreeModelsEnabled: false,
    });

    writeSettings(data.queryClient, { ...settings, areFreeModelsEnabled: true });
    const whileMounted = isModelsStale();
    data.queryClient.setQueryData(modelsKey, (models) => models);
    unmount();
    writeSettings(data.queryClient, settings);

    expect([whileMounted, isModelsStale()]).toEqual([true, false]);
  });

  it('has written an event to the cache before any listener the old window adds later runs', () => {
    const devaim = createFakeDevaim();
    const { data, unmount } = mountWithFakeDevaim(devaim);
    const project = generateProject();
    const updated = { ...project, status: 'setup-failed' as const };
    data.queryClient.setQueryData(projectsQuery(data.projects).queryKey, [project]);
    const seenByTheShell: unknown[] = [];
    data.projects.onProjectUpdated(() => seenByTheShell.push(data.queryClient.getQueryData(projectsQuery(data.projects).queryKey)));

    devaim.emit('projectUpdated', updated);
    unmount();

    expect(seenByTheShell).toEqual([[updated]]);
  });

  it('reads the main process while the computer is offline', async () => {
    onlineManager.setOnline(false);
    const { data, unmount } = mountWithFakeDevaim(createFakeDevaim({ readDevaimFile: () => Promise.resolve('# Offline') }));
    const giveUp = () =>
      new Promise((resolve) => {
        setTimeout(() => {
          resolve('still waiting');
        }, 200);
      });
    try {
      const read = await Promise.race([readDevaimFile(data, 'project-1', 'issue.md'), giveUp()]);
      const queried = await Promise.race([
        data.queryClient.query({ ...devaimFileQuery(data.projects, 'project-1', 'issue.md'), staleTime: 0 }),
        giveUp(),
      ]);

      expect([read, queried]).toEqual(['# Offline', '# Offline']);
    } finally {
      unmount();
    }
  });
});

describe('createGateways', () => {
  it('passes each call of each port to the same method of window.devaim, with all its arguments, and returns its answer', async () => {
    const gateways = createGateways(createEchoingDevaim());
    const calls = Object.values(gateways).flatMap((gateway) =>
      Object.entries(gateway as Record<string, (...args: unknown[]) => unknown>).filter(([method]) => !/^on[A-Z]/.test(method)),
    );

    const answers = await Promise.all(calls.map(([, call]) => call('first', 2, { third: true })));

    expect(answers).toEqual(calls.map(([method]) => ({ method, args: ['first', 2, { third: true }] })));
    expect(calls.length).toBeGreaterThan(0);
  });

  it('passes the listener of each event of each port to window.devaim, and stops it', () => {
    const devaim = createFakeDevaim();
    const gateways = createGateways(devaim);
    const subscriptions = Object.values(gateways).flatMap((gateway) =>
      Object.entries(gateway as Record<string, (listener: (payload: unknown) => void) => () => void>).filter(([method]) =>
        /^on[A-Z]/.test(method),
      ),
    );

    for (const event of EVENT_NAMES) {
      for (const [method, subscribe] of subscriptions.filter(([name]) => name === buildEventSubscriberName(event))) {
        const listener = vi.fn();
        const stop = subscribe(listener);
        devaim.emit(event, { sent: method } as never);
        stop();
        devaim.emit(event, { sent: 'too late' } as never);

        expect(listener.mock.calls, method).toEqual([[{ sent: method }]]);
      }
    }
    expect(subscriptions.length).toBeGreaterThan(0);
  });
});
