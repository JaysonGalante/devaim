import { onlineManager } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, inject } from 'vue';
import { createMemoryHistory } from 'vue-router';
import { EVENT_NAMES, INVOKE_METHODS, SEND_METHODS, buildEventSubscriberName } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateNotification } from '#test-support/generators/notification.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { AGENT_GATEWAY, modelsQuery, projectConnectorsQuery, reviewsQuery, sessionHistoryQuery } from './agents/index.ts';
import type { AppErrorRecord } from './app/error-handler.ts';
import { useUncaughtErrors } from './app/uncaught-errors.ts';
import { CODE_VIEWER_THEME_GATEWAY, savedThemesQuery } from './code-viewer-themes/index.ts';
import { CONFLUENCE_GATEWAY, confluenceTreeQuery } from './confluence/index.ts';
import { DESKTOP_GATEWAY } from './desktop/index.ts';
import { CONVERSATION_GATEWAY } from './conversations/index.ts';
import { GIT_GATEWAY, changesQuery, diffQuery, gitTreeQuery } from './git/index.ts';
import { ISSUE_GATEWAY } from './issues/index.ts';
import { createGateways, mountRendererApp } from './main.ts';
import { MEMORY_GATEWAY } from './memories/index.ts';
import { MIGRATION_GATEWAY, importScanQuery } from './migration/index.ts';
import { MOCKUP_GATEWAY, figmaLinksQuery, figmaMockupsQuery } from './mockups/index.ts';
import { NOTIFICATION_GATEWAY, notificationsQuery } from './notifications/index.ts';
import { PROJECT_GATEWAY, devaimFileQuery, projectsQuery } from './projects/index.ts';
import { REVIEW_GATEWAY, publicationQuery } from './reviews/index.ts';
import { SCHEDULING_GATEWAY, tasksQuery } from './scheduling/index.ts';
import { SETTINGS_GATEWAY, settingsQuery, writeSettings } from './settings/index.ts';
import { useText } from './shared/i18n/index.ts';
import { SKILL_GATEWAY, coreSkillsQuery } from './skills/index.ts';
import { TERMINAL_GATEWAY } from './terminals/index.ts';
import { UPDATE_GATEWAY, updateStateQuery } from './updates/index.ts';

// The wiring of the stores of this computer, which only the app knows.
describe('what this computer keeps for each project', () => {
  it('is forgotten once the project leaves the list, and not while the list is first read', () => {
    localStorage.setItem('unsavedText:deleted/investigation.md', '{}');
    localStorage.setItem('unsavedText:kept/investigation.md', '{}');
    for (const projectId of ['deleted', 'kept']) {
      localStorage.setItem(`changesView:${projectId}`, 'commits');
      localStorage.setItem(`reviewComments:${projectId}`, '[]');
      localStorage.setItem(`seenProject:${projectId}`, '1');
      localStorage.setItem(`runHeader:${projectId}`, 'minimized');
    }
    const { data, unmount } = mountWithFakeDevaim();
    const { queryKey } = projectsQuery(data.projects);
    const [kept, deleted] = [generateProject({ id: 'kept' }), generateProject({ id: 'deleted' })];
    const listKept = () => Object.keys(localStorage).sort();

    data.queryClient.setQueryData(queryKey, [kept, deleted]);
    const onceRead = listKept();
    data.queryClient.setQueryData(queryKey, [kept]);
    const onceDeleted = listKept();
    unmount();
    localStorage.clear();

    expect({ onceRead, onceDeleted }).toEqual({
      onceRead: [
        ...['changesView:deleted', 'changesView:kept'],
        ...['reviewComments:deleted', 'reviewComments:kept'],
        ...['runHeader:deleted', 'runHeader:kept'],
        ...['seenProject:deleted', 'seenProject:kept'],
        ...['unsavedText:deleted/investigation.md', 'unsavedText:kept/investigation.md'],
      ],
      onceDeleted: ['changesView:kept', 'reviewComments:kept', 'runHeader:kept', 'seenProject:kept', 'unsavedText:kept/investigation.md'],
    });
  });
});

// The app without its window, which reads the main process as it starts.
const NoWindow = defineComponent(() => () => null);

function mountWithFakeDevaim(devaim = createFakeDevaim()) {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const instance = mountRendererApp(target, { root: NoWindow, history: createMemoryHistory(), gateways: createGateways(devaim) });
  return {
    ...instance,
    unmount: () => {
      instance.app.unmount();
      target.remove();
    },
  };
}

// Each call answers with its name and the arguments it got, so a test sees which method of window.devaim ran, and how.
// A call the main process does not answer, such as writing to a terminal, answers too, for the test only.
function createEchoingDevaim() {
  const echo =
    (method: string) =>
    (...args: unknown[]) =>
      Promise.resolve({ method, args });
  return createFakeDevaim(Object.fromEntries([...INVOKE_METHODS, ...SEND_METHODS].map((method) => [method, echo(method)])));
}

afterEach(() => {
  onlineManager.setOnline(true);
});

describe('mountRendererApp', () => {
  it('installs Pinia, Vue Router, Vue Query, the global error handler and the texts in the language of the app', async () => {
    const reported: AppErrorRecord[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const target = document.createElement('div');
    document.body.appendChild(target);
    const devaim = createFakeDevaim({ logWindowError: () => {} });
    devaim.appLanguage = 'fr';

    const { app, pinia, router, data } = mountRendererApp(target, {
      root: NoWindow,
      history: createMemoryHistory(),
      gateways: createGateways(devaim),
      onError: (record) => {
        reported.push(record);
      },
    });
    try {
      await router.isReady();
      app.config.errorHandler?.(new UserFacingError('errors.unexpected', { message: 'test' }), null, 'mount');

      expect(target.innerHTML).toBe('<!---->');
      expect(router.currentRoute.value.name).toBe('overview');
      expect(data.queryClient.getDefaultOptions()).toMatchObject({
        queries: { networkMode: 'always', retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false },
        mutations: { networkMode: 'always' },
      });
      expect(reported).toHaveLength(1);
      expect(useUncaughtErrors(pinia).last).toEqual({ key: 'errors.unexpected', params: { message: 'test' } });
      expect(devaim.logWindowError.mock.calls).toEqual([['mount', expect.stringContaining('errors.unexpected')]]);
      expect(app.runWithContext(() => useText())(text('common.cancel'))).toBe('Annuler');
    } finally {
      app.unmount();
      target.remove();
    }
  });

  it('hears the errors that Vue does not see, until the app is unmounted', () => {
    const devaim = createFakeDevaim({ logWindowError: () => {} });
    const { pinia, unmount } = mountWithFakeDevaim(devaim);
    const fail = (message: string) => window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error(message) }));

    fail('No browser');
    unmount();
    fail('Too late');

    const { last, count } = useUncaughtErrors(pinia);
    expect({ last, count }).toEqual({ last: { key: 'errors.unexpected', params: { message: 'No browser' } }, count: 1 });
    expect(devaim.logWindowError.mock.calls).toEqual([['unhandledrejection', expect.stringMatching(/^Error: No browser\n/)]]);
  });

  it('keeps the themes of the code that it started with, although no screen shows them', () => {
    const { data, unmount } = mountWithFakeDevaim();
    try {
      const { queryKey } = savedThemesQuery(data.codeViewerThemes);

      expect(data.queryClient.getQueryDefaults(queryKey)).toEqual({ staleTime: Infinity, gcTime: Infinity });
    } finally {
      unmount();
    }
  });

  it('gives the components the gateway of each context', () => {
    const { app, data, unmount } = mountWithFakeDevaim();
    try {
      const provided = app.runWithContext(() => ({
        settings: inject(SETTINGS_GATEWAY),
        codeViewerThemes: inject(CODE_VIEWER_THEME_GATEWAY),
        projects: inject(PROJECT_GATEWAY),
        issues: inject(ISSUE_GATEWAY),
        agents: inject(AGENT_GATEWAY),
        reviews: inject(REVIEW_GATEWAY),
        git: inject(GIT_GATEWAY),
        confluence: inject(CONFLUENCE_GATEWAY),
        mockups: inject(MOCKUP_GATEWAY),
        terminals: inject(TERMINAL_GATEWAY),
        conversations: inject(CONVERSATION_GATEWAY),
        scheduling: inject(SCHEDULING_GATEWAY),
        notifications: inject(NOTIFICATION_GATEWAY),
        skills: inject(SKILL_GATEWAY),
        memories: inject(MEMORY_GATEWAY),
        migration: inject(MIGRATION_GATEWAY),
        updates: inject(UPDATE_GATEWAY),
        desktop: inject(DESKTOP_GATEWAY),
      }));

      expect(provided.settings).toBe(data.settings);
      expect(provided.codeViewerThemes).toBe(data.codeViewerThemes);
      expect(provided.projects).toBe(data.projects);
      expect(provided.issues).toBe(data.issues);
      expect(provided.agents).toBe(data.agents);
      expect(provided.reviews).toBe(data.reviews);
      expect(provided.git).toBe(data.git);
      expect(provided.confluence).toBe(data.confluence);
      expect(provided.mockups).toBe(data.mockups);
      expect(provided.terminals).toBe(data.terminals);
      expect(provided.conversations).toBe(data.conversations);
      expect(provided.scheduling).toBe(data.scheduling);
      expect(provided.notifications).toBe(data.notifications);
      expect(provided.skills).toBe(data.skills);
      expect(provided.memories).toBe(data.memories);
      expect(provided.migration).toBe(data.migration);
      expect(provided.updates).toBe(data.updates);
      expect(provided.desktop).toBe(data.desktop);
    } finally {
      unmount();
    }
  });

  it('writes the events of the main process to the cache, until the app is unmounted', () => {
    const devaim = createFakeDevaim();
    const { data, unmount } = mountWithFakeDevaim(devaim);
    const settings = generateSettings({ theme: 'dark' });
    const task = { ...generateScheduledTask(), nextRunAt: null };
    const notification = generateNotification();
    const updateState = { currentVersion: '0.6.0', check: null };
    const connectedEvents = [
      'settingsUpdated',
      'projectUpdated',
      'devaimFileChanged',
      'confluenceImagesChanged',
      'taskUpdated',
      'notificationAdded',
      'updateChecked',
    ] as const;
    const listenersWhileMounted = connectedEvents.map((event) => devaim.countListeners(event));
    data.queryClient.setQueryData(tasksQuery(data.scheduling).queryKey, []);
    data.queryClient.setQueryData(notificationsQuery(data.notifications).queryKey, []);

    devaim.emit('settingsUpdated', settings);
    devaim.emit('devaimFileChanged', { projectId: 'project-1', fileName: 'issue.md', content: '# The issue' });
    devaim.emit('taskUpdated', task);
    devaim.emit('notificationAdded', notification);
    devaim.emit('updateChecked', updateState);
    unmount();

    expect(listenersWhileMounted).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(data.queryClient.getQueryData(settingsQuery(data.settings).queryKey)).toEqual(settings);
    expect(data.queryClient.getQueryData(devaimFileQuery(data.projects, 'project-1', 'issue.md').queryKey)).toBe('# The issue');
    expect(data.queryClient.getQueryData(tasksQuery(data.scheduling).queryKey)).toEqual([task]);
    expect(data.queryClient.getQueryData(notificationsQuery(data.notifications).queryKey)).toEqual([notification]);
    expect(data.queryClient.getQueryData(updateStateQuery(data.updates).queryKey)).toEqual(updateState);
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

  it('marks stale the publication of a project when its report changes, until the app is unmounted', () => {
    const devaim = createFakeDevaim();
    const { data, unmount } = mountWithFakeDevaim(devaim);
    const reportKey = devaimFileQuery(data.projects, 'project-1', 'reviews/functional-review.md').queryKey;
    const publicationKey = publicationQuery(data.reviews, 'project-1').queryKey;
    const isPublicationStale = () => data.queryClient.getQueryState(publicationKey)?.isInvalidated;
    data.queryClient.setQueryData(publicationKey, null);

    devaim.emit('devaimFileChanged', { projectId: 'project-1', fileName: 'reviews/functional-review.md', content: '# Report' });
    const whileMounted = isPublicationStale();
    data.queryClient.setQueryData(publicationKey, null);
    unmount();
    data.queryClient.setQueryData(reportKey, '# Rewritten');

    expect([whileMounted, isPublicationStale()]).toEqual([true, false]);
  });

  it('marks stale the git tree of a project when its branches change, until the app is unmounted', () => {
    const devaim = createFakeDevaim();
    const { data, unmount } = mountWithFakeDevaim(devaim);
    const project = generateProject({ id: 'project-1' });
    const treeKey = gitTreeQuery(data.git, 'project-1').queryKey;
    const isTreeStale = () => data.queryClient.getQueryState(treeKey)?.isInvalidated;
    data.queryClient.setQueryData(projectsQuery(data.projects).queryKey, [project]);
    data.queryClient.setQueryData(treeKey, { repo: 'acme/shop' } as never);

    devaim.emit('projectUpdated', { ...project, branch: 'dev-1-renamed' });
    const whileMounted = isTreeStale();
    data.queryClient.setQueryData(treeKey, { repo: 'acme/shop' } as never);
    unmount();
    data.queryClient.setQueryData(projectsQuery(data.projects).queryKey, [project]);

    expect([whileMounted, isTreeStale()]).toEqual([true, false]);
  });

  it('marks stale the copy of the Confluence pages of a project when the agent edits a page, until the app is unmounted', () => {
    const devaim = createFakeDevaim();
    const { data, unmount } = mountWithFakeDevaim(devaim);
    const pageKey = devaimFileQuery(data.projects, 'project-1', 'confluence/pages/101.md').queryKey;
    const treeKey = confluenceTreeQuery(data.confluence, 'project-1').queryKey;
    const isTreeStale = () => data.queryClient.getQueryState(treeKey)?.isInvalidated;
    data.queryClient.setQueryData(treeKey, null);

    devaim.emit('devaimFileChanged', { projectId: 'project-1', fileName: 'confluence/pages/101.md', content: '# Edited' });
    const whileMounted = isTreeStale();
    data.queryClient.setQueryData(treeKey, null);
    unmount();
    data.queryClient.setQueryData(pageKey, '# Edited again');

    expect([whileMounted, isTreeStale()]).toEqual([true, false]);
  });

  it('marks stale the Figma links of a project when the agent writes its decisions, until the app is unmounted', () => {
    const devaim = createFakeDevaim();
    const { data, unmount } = mountWithFakeDevaim(devaim);
    const decisionsKey = devaimFileQuery(data.projects, 'project-1', 'decisions.md').queryKey;
    const linksKey = figmaLinksQuery(data.mockups, 'project-1').queryKey;
    const isLinksStale = () => data.queryClient.getQueryState(linksKey)?.isInvalidated;
    data.queryClient.setQueryData(linksKey, []);

    devaim.emit('devaimFileChanged', { projectId: 'project-1', fileName: 'decisions.md', content: 'https://www.figma.com/design/AbC123' });
    const whileMounted = isLinksStale();
    data.queryClient.setQueryData(linksKey, []);
    unmount();
    data.queryClient.setQueryData(decisionsKey, '# Rewritten');

    expect([whileMounted, isLinksStale()]).toEqual([true, false]);
  });

  it('marks stale the reviews of every project when the main process synced the skills, until the app is unmounted', () => {
    const devaim = createFakeDevaim();
    const { data, unmount } = mountWithFakeDevaim(devaim);
    const reviewsKey = reviewsQuery(data.agents, 'project-1').queryKey;
    const isReviewsStale = () => data.queryClient.getQueryState(reviewsKey)?.isInvalidated;
    data.queryClient.setQueryData(reviewsKey, []);

    devaim.emit('coreSkillsSynced', { checkedAt: '2026-12-18T10:00:00.000Z' });
    const whileMounted = isReviewsStale();
    data.queryClient.setQueryData(reviewsKey, []);
    unmount();
    devaim.emit('coreSkillsSynced', { checkedAt: '2026-12-18T11:00:00.000Z' });

    expect([whileMounted, isReviewsStale()]).toEqual([true, false]);
  });

  it('has written an event to the cache before any listener added later runs', () => {
    const devaim = createFakeDevaim();
    const { data, unmount } = mountWithFakeDevaim(devaim);
    const project = generateProject();
    const updated = { ...project, status: 'setup-failed' as const };
    data.queryClient.setQueryData(projectsQuery(data.projects).queryKey, [project]);
    const seenLater: unknown[] = [];
    data.projects.onProjectUpdated(() => seenLater.push(data.queryClient.getQueryData(projectsQuery(data.projects).queryKey)));

    devaim.emit('projectUpdated', updated);
    unmount();

    expect(seenLater).toEqual([[updated]]);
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
      const read = await Promise.race([
        data.queryClient.query({ ...devaimFileQuery(data.projects, 'project-1', 'issue.md'), staleTime: 0 }),
        giveUp(),
      ]);

      expect(read).toBe('# Offline');
    } finally {
      unmount();
    }
  });
});

describe('createGateways', () => {
  it('passes each call of each port to the same method of window.devaim, with all its arguments, and returns its answer', async () => {
    const gateways = createGateways(createEchoingDevaim());
    const calls = Object.values(gateways).flatMap((gateway) =>
      Object.entries(gateway as Record<string, unknown>).filter(
        (entry): entry is [string, (...args: unknown[]) => unknown] => typeof entry[1] === 'function' && !/^on[A-Z]/.test(entry[0]),
      ),
    );

    const answers = await Promise.all(calls.map(([, call]) => call('first', 2, { third: true })));

    expect(answers).toEqual(calls.map(([method]) => ({ method, args: ['first', 2, { third: true }] })));
    expect(calls.length).toBeGreaterThan(0);
  });

  it('gives the language of the app and the platform that the preload sets, and no other value', () => {
    const devaim = createFakeDevaim();
    devaim.appLanguage = 'fr';
    devaim.platform = 'darwin';

    const values = Object.entries(createGateways(devaim)).flatMap(([port, gateway]) =>
      Object.entries(gateway as Record<string, unknown>)
        .filter(([, value]) => typeof value !== 'function')
        .map(([name, value]) => [`${port}.${name}`, value]),
    );

    expect(values).toEqual([
      ['desktop.appLanguage', 'fr'],
      ['desktop.platform', 'darwin'],
    ]);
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

describe('the watchers of every context, together', () => {
  const project = generateProject({ id: 'project-1', worktreePath: '/worktrees/shop' });
  const settings = generateSettings();
  const changedFile = { path: 'src/cart.ts', status: 'M', isUntracked: false };
  const link = { fileKey: 'AbC123', nodeId: null, url: 'https://www.figma.com/design/AbC123/Shop' };

  // Seeds what the watchers read, then the data of every context, so that only what an event marks is stale.
  function mountWithEveryKey() {
    const devaim = createFakeDevaim();
    const { data, unmount } = mountWithFakeDevaim(devaim);
    const file = (fileName: string) => devaimFileQuery(data.projects, 'project-1', fileName).queryKey;
    writeSettings(data.queryClient, settings);
    data.queryClient.setQueryData(projectsQuery(data.projects).queryKey, [project]);
    for (const fileName of ['issue.md', 'reviews/functional-review.md', 'confluence/pages/101.md']) {
      data.queryClient.setQueryData(file(fileName), '# Before');
    }
    const keys = {
      models: modelsQuery(data.agents).queryKey,
      sessions: sessionHistoryQuery(data.agents).queryKey,
      connectors: projectConnectorsQuery(data.agents, 'project-1').queryKey,
      reviews: reviewsQuery(data.agents, 'project-1').queryKey,
      publication: publicationQuery(data.reviews, 'project-1').queryKey,
      changes: changesQuery(data.git, 'project-1').queryKey,
      diff: diffQuery(data.git, 'project-1', { file: changedFile, scope: { kind: 'uncommitted' } }).queryKey,
      tree: gitTreeQuery(data.git, 'project-1').queryKey,
      confluenceTree: confluenceTreeQuery(data.confluence, 'project-1').queryKey,
      figmaLinks: figmaLinksQuery(data.mockups, 'project-1').queryKey,
      figmaMockups: figmaMockupsQuery(data.mockups, link).queryKey,
      coreSkills: coreSkillsQuery(data.skills).queryKey,
      importScan: importScanQuery(data.migration).queryKey,
    };
    for (const [name, key] of Object.entries(keys)) data.queryClient.setQueryData(key, { seeded: name } as never);
    const listStale = () =>
      Object.entries(keys)
        .filter(([, key]) => data.queryClient.getQueryState(key)?.isInvalidated)
        .map(([name]) => name)
        .sort();
    return { devaim, listStale, unmount };
  }

  it.each([
    { change: 'the agent writes issue.md', file: 'issue.md', stale: ['figmaLinks'] },
    { change: 'the agent writes the report', file: 'reviews/functional-review.md', stale: ['publication'] },
    { change: 'the agent edits a copied page', file: 'confluence/pages/101.md', stale: ['confluenceTree', 'figmaLinks'] },
  ])('marks stale only what the main process reads from a file, across every context: $change', ({ file, stale }) => {
    const { devaim, listStale, unmount } = mountWithEveryKey();

    devaim.emit('devaimFileChanged', { projectId: 'project-1', fileName: file, content: '# After' });
    unmount();

    expect(listStale()).toEqual(stale);
  });

  it('marks stale only what the main process reads from the worktree of a project, across every context', () => {
    const { devaim, listStale, unmount } = mountWithEveryKey();

    devaim.emit('projectUpdated', { ...project, worktreePath: '/worktrees/moved' });
    unmount();

    expect(listStale()).toEqual([
      'changes',
      'confluenceTree',
      'connectors',
      'diff',
      'figmaLinks',
      'publication',
      'reviews',
      'sessions',
      'tree',
    ]);
  });

  it('marks stale only what the main process reads from the repositories, across every context', () => {
    const { devaim, listStale, unmount } = mountWithEveryKey();

    devaim.emit('settingsUpdated', { ...settings, defaultRepositoryId: 'repository-other' });
    unmount();

    expect(listStale()).toEqual(['changes', 'connectors', 'diff', 'tree']);
  });

  it('marks stale only what the main process reads from the repository path, across every context', () => {
    const { devaim, listStale, unmount } = mountWithEveryKey();

    devaim.emit('settingsUpdated', { ...settings, repoPath: '/repositories/other' });
    unmount();

    expect(listStale()).toEqual(['connectors', 'coreSkills', 'importScan', 'sessions']);
  });
});
