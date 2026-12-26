import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { foldersQuery, projectTypesQuery, projectsQuery } from '#renderer/projects/index.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import { generateNotification } from '#test-support/generators/notification.ts';
import { generateProject, generateProjectTypeLabels } from '#test-support/generators/project.ts';
import { generateProjectFolder } from '#test-support/generators/project-folder.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import AppSidebar from './AppSidebar.vue';
import type { Selection } from './selection.ts';

const PROJECT = generateProject({ issue: generateIssue({ title: 'CSV import' }) });
const FOLDER = generateProjectFolder({ name: 'Imports' });

afterEach(() => {
  localStorage.clear();
});

async function drawSidebar({ selection = null, language = 'en' }: { selection?: Selection; language?: Language } = {}) {
  const devaim = createFakeDevaim({
    listNotifications: () => Promise.resolve([generateNotification({ target: { kind: 'scheduled-tasks', taskId: 'task-1' } })]),
    markNotificationsRead: () => Promise.resolve([]),
    deleteFolder: () => Promise.resolve({ projects: [], folders: [], failures: [] }),
  });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [{ ...PROJECT, folderId: FOLDER.id }]);
  app.data.queryClient.setQueryData(foldersQuery(devaim).queryKey, [FOLDER]);
  app.data.queryClient.setQueryData(projectTypesQuery(devaim).queryKey, generateProjectTypeLabels());
  const asked = { select: vi.fn(), createProject: vi.fn(), projectsDeleted: vi.fn(), openNotification: vi.fn() };
  const props = {
    selection,
    revealed: null,
    onSelect: asked.select,
    onCreateProject: asked.createProject,
    onProjectsDeleted: asked.projectsDeleted,
    onOpenNotification: asked.openNotification,
  };
  const { host, island } = await app.mountScreen(AppSidebar, props);
  await vi.waitFor(() => {
    expect(app.data.queryClient.isFetching()).toBe(0);
  });
  return { asked, host, island, props };
}

function listCurrent(): Array<string | undefined> {
  return screen.queryAllByRole('button', { current: 'page' }).map((button) => button.textContent.replace(/\s+/g, ' ').trim());
}

describe('the sidebar of the window', () => {
  it.each<{ language: Language; links: string[]; bell: RegExp }>([
    { language: 'en', links: ['Scheduled tasks', 'Settings', 'Help'], bell: /^Notifications/ },
    { language: 'fr', links: ['Tâches planifiées', 'Paramètres', 'Aide'], bell: /^Notifications/ },
  ])('has the bell before its buttons, and the links to the views under the projects ($language)', async ({ language, links, bell }) => {
    const { host } = await drawSidebar({ language });

    const buttons = within(host).getAllByRole('button');

    expect(buttons[0]?.getAttribute('aria-label')).toMatch(bell);
    expect(buttons.slice(-3).map((button) => button.textContent.trim())).toEqual(links);
  });

  it.each<{ selection: Selection; current: string[] }>([
    { selection: null, current: [] },
    { selection: 'tasks', current: ['Scheduled tasks'] },
    { selection: 'settings', current: ['Settings'] },
    { selection: 'help', current: ['Help'] },
    { selection: PROJECT.id, current: [expect.stringMatching(/^CSV import/) as string] },
  ])('marks what the window shows as the current one: $selection', async ({ selection, current }) => {
    const { host } = await drawSidebar({ selection });

    expect(listCurrent()).toEqual(current);
    expect(host.querySelectorAll('.is-selected')).toHaveLength(current.length);
  });

  it('follows what the shell shows', async () => {
    const { island, props } = await drawSidebar({ selection: 'tasks' });

    island.update({ ...props, selection: PROJECT.id });
    await nextTick();

    expect(listCurrent()).toEqual([expect.stringMatching(/^CSV import/)]);
  });

  it('asks the shell to show a view or a project, to create a project, and to open a notification', async () => {
    const { asked } = await drawSidebar();

    for (const name of ['Scheduled tasks', 'Settings', 'Help', /^CSV import/, 'New project']) {
      await userEvent.click(screen.getByRole('button', { name }));
    }
    await userEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
    const list = screen.getByRole('dialog', { name: 'Notifications' });
    await userEvent.click(within(within(list).getByRole('list')).getAllByRole('button')[0] ?? list);

    expect({
      selected: asked.select.mock.calls,
      created: asked.createProject.mock.calls,
      opened: asked.openNotification.mock.calls,
    }).toEqual({
      selected: [['tasks'], ['settings'], ['help'], [PROJECT.id]],
      created: [[null]],
      opened: [[{ kind: 'scheduled-tasks', taskId: 'task-1' }]],
    });
  });

  it('unfolds the folder that the shell gives, such as that of a new project', async () => {
    const { island, props } = await drawSidebar();
    const folder = screen.getByRole('button', { name: /^Imports/ });
    await userEvent.click(folder);
    const before = folder.getAttribute('aria-expanded');

    island.update({ ...props, revealed: { folderId: FOLDER.id } });
    await nextTick();

    expect([before, folder.getAttribute('aria-expanded')]).toEqual(['false', 'true']);
  });

  it('tells the shell which projects a deleted folder took with it', async () => {
    const { asked } = await drawSidebar();

    await userEvent.click(screen.getByRole('button', { name: 'Actions for Imports' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete folder' }));

    await vi.waitFor(() => {
      expect(asked.projectsDeleted.mock.calls).toEqual([[[PROJECT.id]]]);
    });
  });

  it('has no accessibility violation', async () => {
    const { host } = await drawSidebar({ selection: 'settings' });

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
