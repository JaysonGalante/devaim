import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AppNotification, NotificationKind, Project } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { createTestCollection, createTestSettings } from '#test-support/fakes.ts';
import { generateNotification, generateNotificationDraft } from '#test-support/generators/notification.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { buildInvestigationDoneNotificationDraft } from '../domain/notification.ts';
import { createNotification, notifyUser, notifyUserOfFileChange, notifyUserOfTurn } from './notify-user.ts';

function setUpNotifications({ mutedNotificationKinds = [] as NotificationKind[], isWindowFocused = false } = {}) {
  const directory = createTemporaryDirectory();
  const shownNotifications: AppNotification[] = [];
  const sentEvents: Array<{ event: string; payload: unknown }> = [];
  return {
    shownNotifications,
    sentEvents,
    dependencies: {
      settings: createTestSettings(directory, { mutedNotificationKinds }),
      notifications: createTestCollection<AppNotification>(directory, 'notification'),
      projects: createTestCollection<Project>(directory, 'project'),
      desktopNotifier: {
        isWindowFocused: () => isWindowFocused,
        show: (notification: AppNotification) => shownNotifications.push(notification),
      },
      notify: (event: string, payload: unknown) => sentEvents.push({ event, payload }),
    },
  };
}

describe('notifyUser', () => {
  it('saves the notification, sends it to the window and shows it on the desktop', () => {
    const { dependencies, shownNotifications, sentEvents } = setUpNotifications();
    const project = generateProject();

    const notification = notifyUser(dependencies, buildInvestigationDoneNotificationDraft(project));

    assert.deepEqual(dependencies.notifications.fetchAll(), [notification]);
    assert.deepEqual(sentEvents, [{ event: 'notificationAdded', payload: notification }]);
    assert.deepEqual(shownNotifications, [notification]);
  });

  it('drops the oldest notification beyond 100', () => {
    const { dependencies } = setUpNotifications();
    const oldestNotification = generateNotification();
    dependencies.notifications.insert(oldestNotification);
    for (let index = 1; index < 100; index += 1) dependencies.notifications.insert(generateNotification());

    const notification = notifyUser(dependencies, generateNotificationDraft());

    const notificationIds = dependencies.notifications.fetchAll().map(({ id }) => id);
    assert.equal(notificationIds.length, 100);
    assert.equal(notificationIds[0], notification?.id);
    assert.equal(notificationIds.includes(oldestNotification.id), false);
  });

  itParam(
    'skips ${value.label}',
    [
      {
        label: 'a kind the user turned off',
        mutedNotificationKinds: ['investigation-done'],
        isWindowFocused: false,
        kind: 'investigation-done',
      },
      { label: 'an agent that finished while devaim is in front', mutedNotificationKinds: [], isWindowFocused: true, kind: 'agent-done' },
    ] as const,
    ({ mutedNotificationKinds, isWindowFocused, kind }) => {
      const { dependencies, shownNotifications } = setUpNotifications({
        mutedNotificationKinds: [...mutedNotificationKinds],
        isWindowFocused,
      });

      const notification = notifyUser(dependencies, generateNotificationDraft({ kind }));

      assert.equal(notification, null);
      assert.deepEqual(dependencies.notifications.fetchAll(), []);
      assert.deepEqual(shownNotifications, []);
    },
  );
});

describe('createNotification', () => {
  it('saves the notification and sends it to the window, without showing it on the desktop', () => {
    const { dependencies, shownNotifications, sentEvents } = setUpNotifications();

    const notification = createNotification(dependencies, generateNotificationDraft());

    assert.deepEqual(
      { saved: dependencies.notifications.fetchAll(), sentEvents, shownNotifications },
      { saved: [notification], sentEvents: [{ event: 'notificationAdded', payload: notification }], shownNotifications: [] },
    );
  });
});

describe('notifyUserOfFileChange', () => {
  itParam(
    '${value.label}',
    [
      {
        label: 'notifies when the investigation becomes done',
        previousContent: '{"status":"investigating"}',
        content: '{"status":"done"}',
        expectedTitleKeys: ['notifications.investigationDone.title'],
      },
      {
        label: 'stays quiet when an investigation already done changes again',
        previousContent: '{"status":"done"}',
        content: '{"status":"done","confidence":90}',
        expectedTitleKeys: [],
      },
    ],
    ({ previousContent, content, expectedTitleKeys }) => {
      const { dependencies } = setUpNotifications();
      const project = generateProject();
      dependencies.projects.insert(project);

      notifyUserOfFileChange(dependencies, {
        change: { projectId: project.id, fileName: 'investigation-status.json', content },
        previousContent,
      });

      assert.deepEqual(
        dependencies.notifications.fetchAll().map(({ title }) => title.key),
        expectedTitleKeys,
      );
    },
  );

  itParam(
    '${value.label}',
    [
      {
        label: 'notifies an event of the main agent',
        content: '{"type":"error","at":"t2","sessionId":"ses_main","message":"Quota"}',
        expectedTitleKeys: ['notifications.agentError.title'],
      },
      {
        label: 'stays quiet on an event of a sub-agent',
        content: '{"type":"idle","at":"t2","sessionId":"ses_child"}',
        expectedTitleKeys: [],
      },
      {
        label: 'stays quiet on a turn that the user stopped',
        content: '{"type":"stopped","at":"t2","sessionId":"ses_main"}',
        expectedTitleKeys: [],
      },
    ],
    ({ content, expectedTitleKeys }) => {
      const { dependencies } = setUpNotifications();
      const project = generateProject({ agentSessionId: 'ses_main' });
      dependencies.projects.insert(project);

      notifyUserOfFileChange(dependencies, {
        change: { projectId: project.id, fileName: 'agent-event.json', content },
        previousContent: null,
      });

      assert.deepEqual(
        dependencies.notifications.fetchAll().map(({ title }) => title.key),
        expectedTitleKeys,
      );
    },
  );

  it('stays quiet when the project was deleted', () => {
    const { dependencies } = setUpNotifications();

    notifyUserOfFileChange(dependencies, {
      change: { projectId: 'deleted-project', fileName: 'investigation-status.json', content: '{"status":"done"}' },
      previousContent: null,
    });

    assert.deepEqual(dependencies.notifications.fetchAll(), []);
  });
});

describe('notifyUserOfTurn', () => {
  itParam(
    'gives ${value.kinds} for a turn that ${value.outcome}',
    [
      { outcome: 'succeeded', kinds: ['agent-done'] },
      { outcome: 'failed', kinds: ['error'] },
      { outcome: 'stopped', kinds: [] },
    ] as const,
    ({ outcome, kinds }) => {
      const { dependencies } = setUpNotifications();
      const project = generateProject();
      dependencies.projects.insert(project);

      notifyUserOfTurn(dependencies, project.id, { outcome, reason: 'Quota exceeded' });

      assert.deepEqual(
        dependencies.notifications.fetchAll().map(({ kind }) => kind),
        kinds,
      );
    },
  );

  it('says why the turn failed', () => {
    const { dependencies } = setUpNotifications();
    const project = generateProject();
    dependencies.projects.insert(project);

    notifyUserOfTurn(dependencies, project.id, { outcome: 'failed', reason: 'Quota exceeded' });

    const [notification] = dependencies.notifications.fetchAll();
    assert.deepEqual(notification?.body, text('notifications.agentError.body', { title: project.issue.title, message: 'Quota exceeded' }));
  });

  it('stays quiet when the project was deleted', () => {
    const { dependencies } = setUpNotifications();

    notifyUserOfTurn(dependencies, 'deleted-project', { outcome: 'succeeded', reason: '' });

    assert.deepEqual(dependencies.notifications.fetchAll(), []);
  });
});
