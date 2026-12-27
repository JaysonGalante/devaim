import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import { projectTypesQuery, projectsQuery } from '#renderer/projects/index.ts';
import type { NextScreen } from '#renderer/workspaces/index.ts';
import type { NotificationTarget, Project, ProjectActivity } from '#shared/contract';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateNotification } from '#test-support/generators/notification.ts';
import { generateProject, generateProjectTypeLabels } from '#test-support/generators/project.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import AppShell from './AppShell.vue';
import { useNavigation } from './navigation.ts';
import type { Selection } from './selection.ts';

// The screens have tests of their own. Here, each one is a region with a field, which writes down the props it gets.
const { props, nextScreen } = vi.hoisted(() => ({
  props: new Map<string, Array<Record<string, unknown>>>(),
  nextScreen: { value: null as NextScreen | null },
}));

function writeDown(name: string, received: Record<string, unknown>): void {
  props.set(name, [...(props.get(name) ?? []), received]);
}

const drawScreen = (name: string) => h('section', { 'aria-label': name }, [h('input', { 'aria-label': `Field of ${name}` })]);

vi.mock('#renderer/scheduling/index.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ScheduledTasksView: defineComponent({
    props: { lastShow: { type: Object, required: true } },
    setup: ({ lastShow }) => {
      writeDown('Tasks', { lastShow });
      return () => drawScreen('Tasks');
    },
  }),
}));

vi.mock('#renderer/workspaces/index.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ProjectWorkspaceView: defineComponent({
    props: { projectId: { type: String, required: true }, isShown: Boolean, lastShow: { type: Object, required: true } },
    setup: (received) => () => {
      writeDown(received.projectId, { ...received });
      return drawScreen(received.projectId);
    },
  }),
  NewProjectView: defineComponent({
    props: { folderId: { type: String, default: null } },
    emits: ['closed'],
    setup: ({ folderId }, { emit }) => {
      writeDown('New project', { folderId });
      return () =>
        h('div', { role: 'dialog', 'aria-label': 'New project' }, [
          h(
            'button',
            {
              onClick: () => {
                emit('closed', nextScreen.value);
              },
            },
            'End',
          ),
        ]);
    },
  }),
}));

vi.mock('./SettingsView.vue', () => ({
  default: defineComponent({
    props: { section: { type: String, default: null }, lastShow: { type: Object, required: true } },
    emits: ['update:section'],
    setup:
      (received, { emit }) =>
      () => {
        writeDown('Settings', { ...received });
        return h('section', { 'aria-label': 'Settings' }, [
          h(
            'button',
            {
              onClick: () => {
                emit('update:section', 'agents');
              },
            },
            'Agents',
          ),
        ]);
      },
  }),
}));

// The window of the test before writes what the user saw as it closes, after the hooks that follow a test.
beforeEach(() => {
  props.clear();
  nextScreen.value = null;
  localStorage.clear();
});

const PROJECTS = ['latest', 'middle', 'oldest'].map((id) => generateProject({ id, folderId: null, repositoryId: 'shop' }));

async function openShell({
  first = 'overview',
  projects = PROJECTS,
  activities = {},
}: { first?: Selection; projects?: Project[]; activities?: Record<string, ProjectActivity> } = {}) {
  const devaim = createFakeDevaim({
    listNotifications: () => Promise.resolve([]),
    markNotificationsRead: () => Promise.resolve([]),
    fetchProjectActivities: () => Promise.resolve(activities),
    fetchBranches: () => Promise.resolve([]),
    fetchRepositoryPullRequests: () => Promise.resolve(null),
  });
  const app = createScreenApp({ devaim });
  const { queryClient } = app.data;
  const { queryKey } = projectsQuery(devaim);
  queryClient.setQueryData(queryKey, projects);
  queryClient.setQueryData(projectTypesQuery(devaim).queryKey, generateProjectTypeLabels());
  queryClient.setQueryData(['projects', 'folders'], []);
  const navigation = await app.mountComposable(() => useNavigation());
  await navigation.show(first);
  const { host } = await app.mountScreen(AppShell, {});
  await settle();
  const act = async (change: () => unknown) => {
    await change();
    await settle();
  };
  return {
    host,
    devaim,
    navigation,
    show: (selection: Selection) => act(() => navigation.show(selection)),
    setProjects: (next: Project[]) => act(() => queryClient.setQueryData(queryKey, next)),
    clickNotification: (target: NotificationTarget) =>
      act(() => {
        devaim.emit('notificationOpened', generateNotification({ target }));
      }),
  };
}

// Lets a route, then what it changes, reach the page.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await nextTick();
}

const findMain = () => screen.getByRole('main');
// The names of the screens beside the sidebar, those that the user sees or the hidden ones.
const listScreens = ({ hidden = false } = {}) =>
  [...findMain().querySelectorAll('section')]
    .filter((section) => section.parentElement?.closest('section') === null)
    .filter((section) => (section.closest('[hidden]') !== null) === hidden)
    .map((section) => section.getAttribute('aria-label') ?? section.querySelector('h1')?.textContent);

describe('AppShell', () => {
  it.each([
    { selection: 'overview', expected: 'Overview' },
    { selection: 'tasks', expected: 'Tasks' },
    { selection: 'settings', expected: 'Settings' },
    { selection: 'help', expected: 'Help' },
    { selection: 'middle', expected: 'middle' },
  ])('draws the screen of the route alone, and marks it in the sidebar: $selection', async ({ selection, expected }) => {
    const { host } = await openShell({ first: selection });

    const current = screen.queryAllByRole('button', { current: 'page' }).filter((button) => !findMain().contains(button));

    expect({ shown: listScreens(), hidden: listScreens({ hidden: true }), current: current.length }).toEqual({
      shown: [expected],
      hidden: [],
      current: 1,
    });
    expect(await listAxeViolations(host)).toEqual([]);
  });

  it('shows what the user picks in the sidebar, and keeps the screens left, hidden, as they were', async () => {
    await openShell({ first: 'latest' });
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Field of latest' });
    await userEvent.type(field, 'typed');

    await userEvent.click(screen.getByRole('button', { name: 'Scheduled tasks' }));
    await settle();
    const elsewhere = { shown: listScreens(), hidden: listScreens({ hidden: true }) };
    await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${PROJECTS[0]?.issue.title ?? ''}`) }));
    await settle();

    expect({ elsewhere, back: listScreens(), field: screen.getByRole('textbox', { name: 'Field of latest' }) === field }).toEqual({
      elsewhere: { shown: ['Tasks'], hidden: ['latest'] },
      back: ['latest'],
      field: true,
    });
    expect(field.value).toBe('typed');
  });

  it('tells a project each time that it shows, and hides it without a new show', async () => {
    const { show } = await openShell({ first: 'latest' });

    await show('latest');
    await show('middle');

    const received = props.get('latest') ?? [];
    expect(received.map(({ isShown }) => isShown)).toEqual([true, true, false]);
    expect(received[0]?.lastShow).not.toBe(received[1]?.lastShow);
    expect(received[1]?.lastShow).toBe(received[2]?.lastShow);
  });

  it('keeps the section that the user picks in Settings', async () => {
    const { navigation } = await openShell({ first: 'settings' });

    await userEvent.click(screen.getByRole('button', { name: 'Agents' }));
    await settle();

    expect({ section: navigation.current.section, given: props.get('Settings')?.at(-1)?.section }).toEqual({
      section: 'agents',
      given: 'agents',
    });
  });

  it('keeps the page that the user picks in Help', async () => {
    const { navigation } = await openShell({ first: 'help' });

    await userEvent.click(within(findMain()).getByRole('button', { name: 'Free project' }));
    await settle();

    expect(navigation.current).toEqual({ selection: 'help', section: 'free-project', place: null, takesFocus: false });
    expect(within(findMain()).getByRole('button', { current: 'page' }).textContent).toBe('Free project');
  });

  it.each([
    { reason: 'the open project is deleted', first: 'middle', left: ['latest', 'oldest'], expected: 'Overview' },
    { reason: 'the last project is deleted', first: 'middle', left: [], expected: 'devaim' },
    { reason: 'another project is deleted', first: 'middle', left: ['latest', 'middle'], expected: 'middle' },
    { reason: 'a project is deleted while a view shows', first: 'tasks', left: ['oldest'], expected: 'Tasks' },
    { reason: 'the last project is deleted while a view shows', first: 'tasks', left: [], expected: 'Tasks' },
  ])('stays, or opens the Overview, once $reason', async ({ first, left, expected }) => {
    const { setProjects, show } = await openShell({ first: 'middle' });
    await show(first);

    screen.getAllByRole('textbox')[0]?.focus();
    await setProjects(PROJECTS.filter(({ id }) => left.includes(id)));

    expect(listScreens()).toEqual([expected]);
    // The screen that goes takes the focus with it: Tab goes on from the one that takes its place.
    expect(document.activeElement === findMain()).toBe(!left.includes('middle') && first === 'middle');
    expect(listScreens({ hidden: true }).includes('middle')).toBe(first !== 'middle' && left.includes('middle'));
  });

  it('keeps the screen of a project in its place while the list changes, so that the user goes on typing', async () => {
    const { setProjects } = await openShell({ first: 'middle' });
    screen.getByRole('textbox', { name: 'Field of middle' }).focus();
    const [latest, middle, oldest] = PROJECTS.map((project) => ({ ...project, status: 'ready' as const }));
    if (!latest || !middle || !oldest) throw new Error('The test has three projects.');

    await setProjects([generateProject({ id: 'newer' }), latest, middle, oldest]);
    await setProjects([middle, oldest]);

    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Field of middle' }));
  });

  it.each(['tasks', 'help', 'overview'])(
    'takes the focus itself when it is asked to and its screen has no place for it: %s',
    async (selection) => {
      const { navigation } = await openShell({ first: selection });
      const before = document.activeElement === findMain();

      await navigation.showAgain();
      await settle();

      expect({ before, after: document.activeElement === findMain() }).toEqual({ before: false, after: true });
    },
  );

  it('leaves the focus where it is when it is not asked for, and to the control that has it', async () => {
    const { navigation, show } = await openShell({ first: 'help' });

    await show('tasks');
    const unasked = document.activeElement === document.body;
    const link = screen.getByRole('button', { name: 'Help' });
    link.focus();
    await navigation.showAgain();
    await settle();

    expect({ unasked, focused: document.activeElement }).toEqual({ unasked: true, focused: link });
  });

  describe('Overview', () => {
    const findOverviewButton = () => screen.getByRole('button', { name: /^Overview/ });
    const nameOf = (id: string) => PROJECTS.find((project) => project.id === id)?.issue.title ?? '';

    it('counts the projects that need the user in the sidebar, whatever the window shows', async () => {
      const { devaim } = await openShell({
        first: 'tasks',
        activities: { middle: { kind: 'waiting-for-user', since: null, reviewId: null } },
      });
      const names = [findOverviewButton().getAttribute('aria-label')];

      devaim.emit('projectActivityChanged', { projectId: 'middle', activity: { kind: 'working', since: null, reviewId: null } });
      await settle();
      names.push(findOverviewButton().getAttribute('aria-label'));

      expect(names).toEqual(['Overview, 1 project needs your attention', 'Overview']);
    });

    it.each([
      { control: () => `Respond: ${nameOf('middle')}`, place: { tab: 'agent', item: null } },
      { control: () => new RegExp(`^${nameOf('middle')}`), place: null },
    ])('opens a project where the user acts from its action, and as they left it from its row: $place', async ({ control, place }) => {
      const { navigation } = await openShell({
        first: 'overview',
        activities: { middle: { kind: 'waiting-for-user', since: null, reviewId: null } },
      });

      await userEvent.click(within(findMain()).getByRole('button', { name: control() }));
      await settle();

      expect(navigation.current).toMatchObject({ selection: 'middle', place });
      expect(props.get('middle')?.at(-1)).toMatchObject({ isShown: true, lastShow: { place } });
    });

    it('takes the focus of the row of the last project, once it is deleted', async () => {
      const [project] = PROJECTS;
      const { setProjects } = await openShell({ projects: PROJECTS.slice(0, 1) });
      within(findMain())
        .getByRole('button', { name: new RegExp(`^${project?.issue.title ?? ''}`) })
        .focus();

      await setProjects([]);

      expect({ shown: listScreens(), isFocused: document.activeElement === findMain() }).toEqual({ shown: ['devaim'], isFocused: true });
    });

    it('no longer counts a project whose agent ended its turn once the user has seen it', async () => {
      localStorage.setItem('seenProjectsSince', '0');
      const { show } = await openShell({
        first: 'overview',
        activities: { middle: { kind: 'idle', lastTurn: { endedAt: '2026-01-05T10:00:00.000Z', outcome: 'succeeded' } } },
      });
      const names = [findOverviewButton().getAttribute('aria-label')];

      for (const selection of ['oldest', 'middle', 'overview']) {
        await show(selection);
        names.push(findOverviewButton().getAttribute('aria-label'));
      }

      expect(names).toEqual([
        ...['Overview, 1 project needs your attention', 'Overview, 1 project needs your attention'],
        ...['Overview', 'Overview'],
      ]);
    });
  });

  describe('dialog of a new project', () => {
    const closeDialog = async (next: NextScreen | null) => {
      nextScreen.value = next;
      await userEvent.click(screen.getByRole('button', { name: 'End' }));
      await settle();
    };

    it.each([{ projects: [] }, { projects: PROJECTS }])(
      'opens from the sidebar and from the Overview, with $projects.length projects, and goes once closed',
      async ({ projects }) => {
        const { navigation } = await openShell({ projects });

        for (const button of screen.getAllByRole('button', { name: 'New project' })) {
          await userEvent.click(button);
          await closeDialog(null);
        }

        expect(props.get('New project')).toEqual([{ folderId: null }, { folderId: null }]);
        expect({ dialog: screen.queryByRole('dialog', { name: 'New project' }), shown: navigation.current.selection }).toEqual({
          dialog: null,
          shown: 'overview',
        });
      },
    );

    it.each<{ next: NextScreen; expected: object }>([
      { next: { kind: 'project', projectId: 'oldest' }, expected: { selection: 'oldest', section: null, place: null, takesFocus: false } },
      {
        next: { kind: 'settings', sectionId: 'accounts' },
        expected: { selection: 'settings', section: 'accounts', place: null, takesFocus: true },
      },
    ])('then shows what it says: $next.kind', async ({ next, expected }) => {
      const { navigation } = await openShell({ first: 'latest' });
      await userEvent.click(screen.getByRole('button', { name: 'New project' }));

      await closeDialog(next);

      expect(navigation.current).toEqual(expected);
      expect(screen.queryByRole('dialog', { name: 'New project' })).toBeNull();
    });
  });

  describe('notification', () => {
    it.each<{ target: NotificationTarget; expected: object }>([
      { target: { kind: 'project', projectId: 'oldest' }, expected: { selection: 'oldest', section: null } },
      { target: { kind: 'scheduled-tasks', taskId: 'task-1' }, expected: { selection: 'tasks', section: null } },
      { target: { kind: 'settings', sectionId: 'about' }, expected: { selection: 'settings', section: 'about' } },
      { target: { kind: 'project', projectId: 'deleted' }, expected: { selection: 'latest', section: null } },
    ])('opens what it is about, and nothing for a project deleted since: $target', async ({ target, expected }) => {
      const { navigation, clickNotification } = await openShell({ first: 'latest' });

      await clickNotification(target);

      expect(navigation.current).toEqual({ ...expected, place: null, takesFocus: false });
    });

    // A dialog over the window, which closes later.
    function openDialog(): HTMLDialogElement {
      const dialog = document.createElement('dialog');
      dialog.append(document.createElement('button'));
      document.body.append(dialog);
      onTestFinished(() => {
        dialog.remove();
      });
      dialog.showModal();
      return dialog;
    }

    it.each([
      { reason: 'the focus is lost', focused: null, isShownAgain: true, isMainFocused: true },
      { reason: 'the focus went back to a control that the user sees', focused: 'Help', isShownAgain: false, isMainFocused: false },
    ])(
      'gives the focus to its screen once the dialog over it closes, only when $reason',
      async ({ focused, isShownAgain, isMainFocused }) => {
        const { navigation, clickNotification } = await openShell({ first: 'latest' });
        const dialog = openDialog();
        await clickNotification({ kind: 'project', projectId: 'oldest' });
        const whileOpen = navigation.current;

        if (focused === null) (document.activeElement as HTMLElement).blur();
        else screen.getByRole('button', { name: focused }).focus();
        dialog.close();
        await settle();

        expect({
          selection: navigation.current.selection,
          isShownAgain: navigation.current !== whileOpen,
          isMainFocused: document.activeElement === findMain(),
        }).toEqual({ selection: 'oldest', isShownAgain, isMainFocused });
      },
    );
  });
});
