import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { projectsQuery } from '#renderer/projects/index.ts';
import { type AppNotification, type InvokeApi, NOTIFICATION_KINDS, type NotificationTarget } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateNotification } from '#test-support/generators/notification.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { NotificationCenterView } from '../index.ts';

const PROJECT = generateProject();
const TWO_HOURS_AGO = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
const INVESTIGATION_DONE = generateNotification({
  kind: 'investigation-done',
  title: text('notifications.investigationDone.title'),
  body: text('notifications.investigationDone.body', { title: 'CSV import' }),
  target: { kind: 'project', projectId: PROJECT.id },
  createdAt: TWO_HOURS_AGO,
});
const SETUP_FAILED = generateNotification({
  kind: 'error',
  title: text('notifications.setupFailed.title'),
  body: text('notifications.setupFailed.body', { title: 'Old project' }),
  target: { kind: 'project', projectId: 'deleted-project' },
  createdAt: TWO_HOURS_AGO,
});
const RELEASE_OUT = generateNotification({
  kind: 'update-available',
  title: text('notifications.updateAvailable.title', { version: '9.9.9' }),
  body: text('notifications.updateAvailable.body'),
  target: { kind: 'settings', sectionId: 'about' },
  createdAt: TWO_HOURS_AGO,
  isRead: true,
});
const TASK_DONE = generateNotification();
const NOTIFICATIONS = [INVESTIGATION_DONE, SETUP_FAILED, RELEASE_OUT];

// Mounts the bell as the shell does, on a main process that keeps the notifications given, or that answers the calls
// given.
async function drawBell({
  notifications = NOTIFICATIONS,
  language = 'en',
  ...calls
}: { notifications?: AppNotification[]; language?: Language } & Partial<InvokeApi> = {}) {
  let stored = notifications;
  const devaim = createFakeDevaim({
    listNotifications: () => Promise.resolve(stored),
    markNotificationsRead: () => {
      stored = stored.map((notification) => ({ ...notification, isRead: true }));
      return Promise.resolve(stored);
    },
    deleteNotifications: () => {
      stored = [];
      return Promise.resolve();
    },
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [PROJECT]);
  // What the bell asked the shell to open, and whether the focus was on the bell then.
  const opened: Array<{ target: NotificationTarget; isBellFocused: boolean }> = [];
  const { host } = await app.mountScreen(NotificationCenterView, {
    onOpen: (target: NotificationTarget) => opened.push({ target, isBellFocused: document.activeElement === findBell() }),
  });
  await vi.waitFor(() => {
    expect(app.data.queryClient.isFetching()).toBe(0);
  });
  return { host, devaim, opened };
}

function findBell(): HTMLElement {
  return screen.getByRole('button', { name: /^Notifications/ });
}

function findPanel(): HTMLElement {
  return screen.getByRole('dialog', { name: 'Notifications' });
}

function findItems(): HTMLElement[] {
  return within(findPanel())
    .getAllByRole('listitem')
    .map((item) => within(item).getByRole('button'));
}

// The texts of a notification, one for each of its lines.
function readLines(item: HTMLElement): string[] {
  return [...(item.querySelector('.notification-text')?.children ?? [])].map((line) => line.textContent.trim());
}

function readTitles(): Array<string | undefined> {
  return findItems().map((item) => readLines(item)[0]);
}

describe('NotificationCenterView', () => {
  it.each<{ language: Language; notifications: AppNotification[]; name: string; count: string | null }>([
    { language: 'en', notifications: NOTIFICATIONS, name: 'Notifications (unread: 2)', count: '2' },
    { language: 'fr', notifications: NOTIFICATIONS, name: 'Notifications (non lues\u00a0: 2)', count: '2' },
    { language: 'en', notifications: [RELEASE_OUT], name: 'Notifications', count: null },
  ])('names the bell $name, with $count on its corner', async ({ language, notifications, name, count }) => {
    await drawBell({ language, notifications });

    const bell = screen.getByRole('button', { name });

    expect(bell.textContent || null).toBe(count);
  });

  it.each<{ language: Language; lines: string[][] }>([
    {
      language: 'en',
      lines: [
        ['Unread: Investigation done', 'The agent finished the investigation of "CSV import".', '2 hours ago'],
        ['Unread: Setup failed', 'The setup of "Old project" failed. Read the Setup tab, then retry.', 'Project deleted', '2 hours ago'],
        ['devaim 9.9.9 is out', 'See what changed and install it in Settings → About.', '2 hours ago'],
      ],
    },
    {
      language: 'fr',
      lines: [
        ['Non lue: Investigation terminée', "L'agent a terminé l'investigation de «\u00a0CSV import\u00a0».", 'il y a 2 heures'],
        [
          "Non lue: Échec de l'installation",
          "L'installation de «\u00a0Old project\u00a0» a échoué. Lisez l'onglet Installation, puis relancez-la.",
          'Projet supprimé',
          'il y a 2 heures',
        ],
        ['devaim 9.9.9 est disponible', 'Découvrez les nouveautés et installez-le dans Paramètres → À propos.', 'il y a 2 heures'],
      ],
    },
  ])('lists the notifications, the latest first, in the window language ($language)', async ({ language, lines }) => {
    await drawBell({ language });

    await userEvent.click(findBell());

    expect({ lines: findItems().map(readLines), focused: document.activeElement }).toEqual({ lines, focused: findItems()[0] });
  });

  // The styles read these classes: the weight and the dot of an unread title, and the color of each kind.
  it('marks the unread notifications, and each kind with its tone', async () => {
    await drawBell({ notifications: NOTIFICATION_KINDS.map((kind, index) => generateNotification({ kind, isRead: index > 0 })) });

    await userEvent.click(findBell());

    expect(
      findItems().map((item) => [
        item.className,
        item.querySelector('.notification-marker')?.className,
        item.querySelector('.notification-marker')?.getAttribute('aria-hidden'),
      ]),
    ).toEqual([
      ['notification-item is-unread', 'notification-marker tone-accent', 'true'],
      ['notification-item', 'notification-marker tone-success', 'true'],
      ['notification-item', 'notification-marker tone-neutral', 'true'],
      ['notification-item', 'notification-marker tone-danger', 'true'],
      ['notification-item', 'notification-marker tone-accent', 'true'],
    ]);
  });

  it('marks the notifications as read once the list closes, and not before', async () => {
    const { devaim } = await drawBell();
    await userEvent.click(findBell());
    const callsWhileOpen = devaim.markNotificationsRead.mock.calls.length;

    await userEvent.keyboard('{Escape}');

    await screen.findByRole('button', { name: 'Notifications' });
    await userEvent.click(findBell());
    expect({ callsWhileOpen, calls: devaim.markNotificationsRead.mock.calls.length, titles: readTitles() }).toEqual({
      callsWhileOpen: 0,
      calls: 1,
      titles: ['Investigation done', 'Setup failed', 'devaim 9.9.9 is out'],
    });
  });

  it.each([
    { about: 'a project', notification: INVESTIGATION_DONE, title: /Investigation done/ },
    { about: 'a scheduled task', notification: TASK_DONE, title: /Scheduled task done/ },
    { about: 'Settings → About', notification: RELEASE_OUT, title: /devaim 9.9.9 is out/ },
  ])('closes the list, gives the focus back to the bell, then opens $about from its notification', async ({ notification, title }) => {
    const { opened } = await drawBell({ notifications: [notification] });
    await userEvent.click(findBell());

    await userEvent.click(screen.getByRole('button', { name: title }));

    expect({ opened, panel: screen.queryByRole('dialog') }).toEqual({
      opened: [{ target: notification.target, isBellFocused: true }],
      panel: null,
    });
  });

  it('opens nothing from the notification of a deleted project, says it is unavailable, still unread, and stays open', async () => {
    const { opened } = await drawBell();
    await userEvent.click(findBell());

    await userEvent.click(screen.getByRole('button', { name: /Setup failed/ }));

    expect({ opened, items: findItems().map((item) => [item.className, item.getAttribute('aria-disabled')]) }).toEqual({
      opened: [],
      items: [
        ['notification-item is-unread', null],
        ['notification-item is-unread', 'true'],
        ['notification-item', null],
      ],
    });
  });

  it('opens what a notification of the system that the user clicks is about, and leaves the list and the focus alone', async () => {
    const { devaim, opened } = await drawBell();

    devaim.emit('notificationOpened', RELEASE_OUT);

    expect({ opened, panel: screen.queryByRole('dialog') }).toEqual({
      opened: [{ target: RELEASE_OUT.target, isBellFocused: false }],
      panel: null,
    });
  });

  it('adds a notification that arrives first in the open list, unread, which stays open and keeps the focus where it is', async () => {
    const { devaim } = await drawBell();
    await userEvent.click(findBell());

    devaim.emit('notificationAdded', TASK_DONE);

    await screen.findByRole('button', { name: 'Notifications (unread: 3)' });
    expect({
      titles: readTitles(),
      focused: findItems().findIndex((item) => item === document.activeElement),
      calls: devaim.markNotificationsRead.mock.calls.length,
    }).toEqual({
      titles: ['Unread: Scheduled task done', 'Unread: Investigation done', 'Unread: Setup failed', 'devaim 9.9.9 is out'],
      focused: 1,
      calls: 0,
    });
  });

  it('has a screen reader say each notification that arrives, even in the same words, and none of the earlier ones', async () => {
    const { devaim } = await drawBell();
    const status = screen.getByRole('status');
    const before = status.textContent;

    devaim.emit('notificationAdded', TASK_DONE);
    await vi.waitFor(() => {
      expect(status.textContent).toBe('Scheduled task done');
    });
    const firstWords = status.firstChild;
    devaim.emit('notificationAdded', generateNotification());

    await vi.waitFor(() => {
      expect(status.contains(firstWords)).toBe(false);
    });
    expect({ before, after: status.textContent, className: status.className }).toEqual({
      before: '',
      after: 'Scheduled task done',
      className: 'visually-hidden',
    });
  });

  it('says that there is no notification, without Clear, and gives the focus to the list, which Escape closes', async () => {
    await drawBell({ notifications: [] });

    await userEvent.click(findBell());
    const shown = {
      text: within(findPanel()).getByRole('listitem').textContent,
      buttons: within(findPanel()).queryAllByRole('button').length,
      isListFocused: document.activeElement === findPanel(),
    };
    await userEvent.keyboard('{Escape}');

    expect({ shown, panel: screen.queryByRole('dialog'), focused: document.activeElement }).toEqual({
      shown: { text: 'No notification yet.', buttons: 0, isListFocused: true },
      panel: null,
      focused: findBell(),
    });
  });

  it('empties the list with Clear, closes it, and gives the focus back to the bell', async () => {
    const { devaim } = await drawBell();
    await userEvent.click(findBell());

    await userEvent.click(within(findPanel()).getByRole('button', { name: 'Clear' }));

    await vi.waitFor(() => {
      expect({ panel: screen.queryByRole('dialog'), focused: document.activeElement }).toEqual({ panel: null, focused: findBell() });
    });
    expect({ name: findBell().title, calls: devaim.deleteNotifications.mock.calls.length }).toEqual({ name: 'Notifications', calls: 1 });
  });

  it('ignores a second click on Clear while it runs, and says it is unavailable', async () => {
    const { call: deleteNotifications, answers } = answerWhenTold<[], undefined>();
    await drawBell({ deleteNotifications });
    await userEvent.click(findBell());
    const clearButton = within(findPanel()).getByRole('button', { name: 'Clear' });

    await userEvent.click(clearButton);
    await vi.waitFor(() => {
      expect(clearButton.getAttribute('aria-disabled')).toBe('true');
    });
    await userEvent.click(clearButton);
    answers[0]?.resolve(undefined);

    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(deleteNotifications).toHaveBeenCalledTimes(1);
  });

  it('tells why Clear failed above the notifications, still unread, stays open, and forgets it once the list closes', async () => {
    const { devaim } = await drawBell({
      notifications: [INVESTIGATION_DONE],
      deleteNotifications: () => Promise.reject(new Error('Disk full')),
    });
    await userEvent.click(findBell());

    await userEvent.click(within(findPanel()).getByRole('button', { name: 'Clear' }));

    const alert = await within(findPanel()).findByRole('alert');
    const failed = {
      alert: alert.textContent,
      isAboveList: alert.nextElementSibling === within(findPanel()).getByRole('list'),
      titles: readTitles(),
      focused: document.activeElement?.textContent,
      marks: devaim.markNotificationsRead.mock.calls.length,
    };
    await userEvent.keyboard('{Escape}');
    await screen.findByRole('button', { name: 'Notifications' });
    await userEvent.click(findBell());
    expect({ failed, alertOnceOpenAgain: screen.queryByRole('alert') }).toEqual({
      failed: { alert: 'Disk full', isAboveList: true, titles: ['Unread: Investigation done'], focused: 'Clear', marks: 0 },
      alertOnceOpenAgain: null,
    });
  });

  it('leaves the focus where the user went when Clear ends after the list closed', async () => {
    const { call: deleteNotifications, answers } = answerWhenTold<[], undefined>();
    const listNotifications = vi.fn<InvokeApi['listNotifications']>().mockResolvedValueOnce(NOTIFICATIONS).mockResolvedValue([]);
    await drawBell({ deleteNotifications, listNotifications });
    await userEvent.click(findBell());
    await userEvent.click(within(findPanel()).getByRole('button', { name: 'Clear' }));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });

    await userEvent.click(document.body);
    answers[0]?.resolve(undefined);

    await screen.findByRole('button', { name: 'Notifications' });
    expect({ panel: screen.queryByRole('dialog'), focused: document.activeElement }).toEqual({ panel: null, focused: document.body });
  });

  it('tells why the notifications could not be read, and not that there is none', async () => {
    await drawBell({ listNotifications: () => Promise.reject(new Error('Unreadable')) });

    await userEvent.click(findBell());

    expect({
      alert: screen.getByRole('alert').textContent,
      list: within(findPanel()).queryByRole('list'),
      buttons: within(findPanel()).queryAllByRole('button').length,
    }).toEqual({ alert: 'Unreadable', list: null, buttons: 0 });
  });

  it.each([
    { state: 'with notifications', notifications: NOTIFICATIONS },
    { state: 'empty', notifications: [] },
  ])('has no accessibility violations $state', async ({ notifications }) => {
    const { host } = await drawBell({ notifications });
    const closed = await listAxeViolations(host);

    await userEvent.click(findBell());

    expect({ closed, open: await listAxeViolations(host) }).toEqual({ closed: [], open: [] });
  });
});
