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
import { findShownIcon } from '#test-support/icons.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import AppSidebar from './AppSidebar.vue';
import type { Selection } from './selection.ts';

const PROJECT = generateProject({ issue: generateIssue({ title: 'CSV import' }) });
const FOLDER = generateProjectFolder({ name: 'Imports' });

afterEach(() => {
  localStorage.clear();
});

async function drawSidebar({
  selection = null,
  attentionCount = 0,
  language = 'en',
}: { selection?: Selection; attentionCount?: number; language?: Language } = {}) {
  const devaim = createFakeDevaim({
    listNotifications: () => Promise.resolve([generateNotification({ target: { kind: 'scheduled-tasks', taskId: 'task-1' } })]),
    markNotificationsRead: () => Promise.resolve([]),
  });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [{ ...PROJECT, folderId: FOLDER.id }]);
  app.data.queryClient.setQueryData(foldersQuery(devaim).queryKey, [FOLDER]);
  app.data.queryClient.setQueryData(projectTypesQuery(devaim).queryKey, generateProjectTypeLabels());
  const asked = { select: vi.fn(), createProject: vi.fn(), openNotification: vi.fn() };
  const props = {
    selection,
    attentionCount,
    onSelect: asked.select,
    onCreateProject: asked.createProject,
    onOpenNotification: asked.openNotification,
  };
  const { host, mounted } = await app.mountScreen(AppSidebar, props);
  await vi.waitFor(() => {
    expect(app.data.queryClient.isFetching()).toBe(0);
  });
  return { asked, host, mounted, props };
}

function listCurrent(): Array<string | undefined> {
  return screen
    .queryAllByRole('button', { current: 'page' })
    .map((button) => button.getAttribute('aria-label') ?? button.textContent.replace(/\s+/g, ' ').trim());
}

describe('the sidebar of the window', () => {
  it.each<{ language: Language; views: [string, string, string, string]; bell: RegExp }>([
    { language: 'en', views: ['Overview', 'Scheduled tasks', 'Settings', 'Help'], bell: /^Notifications/ },
    { language: 'fr', views: ["Vue d'ensemble", 'Tâches planifiées', 'Paramètres', 'Aide'], bell: /^Notifications/ },
  ])('has the bell before its buttons, and the icons of the views under the projects ($language)', async ({ language, views, bell }) => {
    const { host } = await drawSidebar({ language });

    const buttons = within(host).getAllByRole('button');

    expect(buttons[0]?.getAttribute('aria-label')).toMatch(bell);
    expect(buttons.slice(-4).map((button) => [findShownIcon(button), button.getAttribute('aria-label'), button.title])).toEqual([
      ['home', views[0], views[0]],
      ['clock', views[1], views[1]],
      ['gear', views[2], views[2]],
      ['help', views[3], views[3]],
    ]);
  });

  it.each<{ selection: Selection; current: string[] }>([
    { selection: null, current: [] },
    { selection: 'overview', current: ['Overview'] },
    { selection: 'tasks', current: ['Scheduled tasks'] },
    { selection: 'settings', current: ['Settings'] },
    { selection: 'help', current: ['Help'] },
    { selection: PROJECT.id, current: [expect.stringMatching(/^CSV import/) as string] },
  ])('marks what the window shows as the current one: $selection', async ({ selection, current }) => {
    const { host } = await drawSidebar({ selection });

    expect(listCurrent()).toEqual(current);
    expect(host.querySelectorAll('.is-selected')).toHaveLength(current.length);
  });

  it.each<{ language: Language; attentionCount: number; name: string }>([
    { language: 'en', attentionCount: 1, name: 'Overview, 1 project needs your attention' },
    { language: 'en', attentionCount: 3, name: 'Overview, 3 projects need your attention' },
    { language: 'fr', attentionCount: 1, name: "Vue d'ensemble, 1 projet demande votre attention" },
    { language: 'fr', attentionCount: 3, name: "Vue d'ensemble, 3 projets demandent votre attention" },
  ])('says how many projects need the user, for the eyes and for screen readers: $name', async ({ language, attentionCount, name }) => {
    await drawSidebar({ language, attentionCount });

    expect(screen.getByRole('button', { name }).textContent).toBe(String(attentionCount));
  });

  it('follows what the shell shows', async () => {
    const { mounted, props } = await drawSidebar({ selection: 'tasks' });

    mounted.update({ ...props, selection: PROJECT.id });
    await nextTick();

    expect(listCurrent()).toEqual([expect.stringMatching(/^CSV import/)]);
  });

  it('asks the shell to show a view or a project, to create a project, and to open a notification', async () => {
    const { asked } = await drawSidebar();

    for (const name of ['Overview', 'Scheduled tasks', 'Settings', 'Help', /^CSV import/, 'New project']) {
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
      selected: [['overview'], ['tasks'], ['settings'], ['help'], [PROJECT.id]],
      created: [[null]],
      opened: [[{ kind: 'scheduled-tasks', taskId: 'task-1' }]],
    });
  });

  it('has no accessibility violation', async () => {
    const { host } = await drawSidebar({ selection: 'settings' });

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
