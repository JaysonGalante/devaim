import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { FolderDeletion, InvokeApi, Project, ProjectFolder } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import { generateProject, generateProjectTypeLabels } from '#test-support/generators/project.ts';
import { generateProjectFolder } from '#test-support/generators/project-folder.ts';
import { ICONS } from '#renderer/shared/ui/icons.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { foldersQuery, projectTypesQuery, projectsQuery } from '../../application/queries.ts';
import ProjectSidebarView from './ProjectSidebarView.vue';

// Squad holds Bugs, which holds the project CSV import. Spike is outside every folder.
const SQUAD = generateProjectFolder({ id: 'squad', name: 'Squad' });
const BUGS = generateProjectFolder({ id: 'bugs', name: 'Bugs', parentId: 'squad' });
const IMPORTS = generateProjectFolder({ id: 'imports', name: 'Imports' });
const CSV = generateProject({ id: 'csv', type: 'bug', folderId: 'bugs', issue: generateIssue({ title: 'CSV import', number: 101 }) });
const SPIKE = generateProject({ id: 'spike', type: 'free', issue: generateIssue({ source: 'none', title: 'Spike', number: null }) });

interface Options {
  readonly projects?: Project[];
  readonly folders?: ProjectFolder[];
  readonly selectedProjectId?: string | null;
  readonly collapsed?: string[];
  readonly language?: Language;
}

afterEach(() => {
  localStorage.clear();
});

async function drawSidebar({
  projects = [SPIKE, CSV],
  folders = [SQUAD, BUGS, IMPORTS],
  selectedProjectId = null,
  collapsed = [],
  language = 'en',
  ...calls
}: Options & Partial<InvokeApi> = {}) {
  localStorage.setItem('collapsedFolders', JSON.stringify(collapsed));
  const devaim = createFakeDevaim({
    updateProject: (projectId, changes) => Promise.resolve({ ...generateProject(projects.find(({ id }) => id === projectId)), ...changes }),
    updateFolder: (folderId, changes) =>
      Promise.resolve({ ...generateProjectFolder(folders.find(({ id }) => id === folderId)), ...changes }),
    createFolder: (draft) => Promise.resolve(generateProjectFolder(draft)),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  const { queryClient } = app.data;
  queryClient.setQueryData(projectsQuery(devaim).queryKey, projects);
  queryClient.setQueryData(foldersQuery(devaim).queryKey, folders);
  queryClient.setQueryData(projectTypesQuery(devaim).queryKey, generateProjectTypeLabels());
  const asked = { openProject: vi.fn(), createProject: vi.fn(), projectsDeleted: vi.fn() };
  const props = {
    selectedProjectId,
    onOpenProject: asked.openProject,
    onCreateProject: asked.createProject,
    onProjectsDeleted: asked.projectsDeleted,
  };
  const { host, mounted } = await app.mountScreen(ProjectSidebarView, props);
  const update = async (changes: object) => {
    mounted.update({ ...props, ...changes });
    await nextTick();
  };
  return { devaim, asked, host, update };
}

function findList(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Projects' });
}

// The button of a row: the name of a folder or of a project, without its count or its type.
function findRow(name: string, { hidden = false } = {}): HTMLElement {
  return within(findList()).getByRole('button', { name: new RegExp(`^${name}`), hidden });
}

function listRows(): string[] {
  return within(findList())
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label') ?? button.textContent.replace(/\s+/g, ' ').trim())
    .filter((name) => !name.startsWith('Actions for'));
}

async function openMenu(name: string): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: `Actions for ${name}` }));
}

async function choose(name: string, action: string): Promise<void> {
  await openMenu(name);
  await userEvent.click(screen.getByRole('menuitem', { name: action }));
}

function findFocusedName(): string {
  const { activeElement } = document;
  if (activeElement === document.body) return 'the page';
  return activeElement?.getAttribute('aria-label') ?? activeElement?.textContent.replace(/\s+/g, ' ').trim() ?? '';
}

// happy-dom has no drag of its own: the events of a drag of the row, dropped on the target.
async function drag(name: string, target: HTMLElement): Promise<{ isAccepted: boolean }> {
  const row = findRow(name).parentElement ?? document.body;
  await fireEvent(row, new Event('dragstart', { bubbles: true, cancelable: true }));
  const over = new Event('dragover', { bubbles: true, cancelable: true });
  await fireEvent(target, over);
  await fireEvent(target, new Event('drop', { bubbles: true, cancelable: true }));
  await fireEvent(row, new Event('dragend', { bubbles: true }));
  await vi.waitFor(() => {
    expect(document.querySelectorAll('.is-drop-target')).toHaveLength(0);
  });
  return { isAccepted: over.defaultPrevented };
}

describe('the sidebar', () => {
  it.each<{ language: Language; rows: string[]; menu: string }>([
    {
      language: 'en',
      rows: ['Imports0', 'Squad1', 'Bugs1', 'CSV importBug investigation · #101', 'SpikeFree project · No issue'],
      menu: 'Actions for Squad',
    },
    {
      language: 'fr',
      rows: ['Imports0', 'Squad1', 'Bugs1', 'CSV importInvestigation de bug · #101', 'SpikeProjet libre · Aucun ticket'],
      menu: 'Actions pour Squad',
    },
  ])('lists the folders by name, each over what it holds, then the projects ($language)', async ({ language, rows, menu }) => {
    const { host } = await drawSidebar({ language });

    const buttons = within(host.querySelector('nav') ?? host).getAllByRole('button');
    const names = buttons
      .filter((button) => !button.hasAttribute('aria-label'))
      .map((button) => button.textContent.replace(/\s+/g, ' ').trim());

    expect(names).toEqual(rows);
    expect(screen.getByRole('button', { name: menu })).toBeInstanceOf(HTMLButtonElement);
  });

  it.each<{ status: Project['status']; expected: string }>([
    { status: 'ready', expected: 'SpikeFree project · No issue' },
    { status: 'setting-up', expected: 'SpikeFree project · No issueSetup' },
    { status: 'setup-failed', expected: 'SpikeFree project · No issueFailed' },
  ])('says where the setup of a project stands: $status', async ({ status, expected }) => {
    await drawSidebar({ projects: [{ ...SPIKE, status }], folders: [] });

    expect(listRows()).toEqual([expected]);
  });

  // The styles of the sidebar read these classes, the depth and the order of the parts.
  it('gives each row what its styles read: its kind, its depth, its type and its marks', async () => {
    const failed = generateProject({ id: 'failed', type: 'dri', folderId: 'squad', status: 'setup-failed' });
    await drawSidebar({ projects: [SPIKE, CSV, failed], selectedProjectId: 'csv' });
    const describeRow = (button: HTMLElement) => ({
      row: button.parentElement?.className,
      depth: button.parentElement?.style.getPropertyValue('--depth'),
      parts: [...button.children].map((part) => part.className),
    });

    const [imports, squad, , csv, dri] = within(findList())
      .getAllByRole('button')
      .filter((button) => !button.hasAttribute('aria-label'))
      .map(describeRow);

    expect({ imports, squad, csv, dri }).toEqual({
      imports: { row: 'tree-row folder-row', depth: '0', parts: ['icon', 'icon', 'folder-name', 'folder-count'] },
      squad: { row: 'tree-row folder-row', depth: '0', parts: ['icon', 'icon', 'folder-name', 'folder-count'] },
      csv: { row: 'tree-row project-row is-selected', depth: '2', parts: ['type-marker type-bug', 'project-item-text'] },
      dri: { row: 'tree-row project-row', depth: '1', parts: ['type-marker type-dri', 'project-item-text', 'pill tone-danger'] },
    });
  });

  it('ties each folder to what it holds, and tells the count of its projects in full', async () => {
    await drawSidebar();
    const squad = findRow('Squad');

    const group = document.getElementById(squad.getAttribute('aria-controls') ?? '');

    expect(group?.contains(findRow('Bugs'))).toBe(true);
    expect(group?.contains(findRow('Imports'))).toBe(false);
    expect(within(squad).getByTitle('1 projects').textContent.trim()).toBe('1');
  });

  it('lists the actions of a folder, with its deletion last and in red', async () => {
    await drawSidebar();

    await openMenu('Squad');
    const items = screen.getAllByRole('menuitem').map((item) => [item.textContent.trim(), item.classList.contains('is-danger')]);

    expect(items).toEqual([
      ['New project here', false],
      ['New subfolder', false],
      ['Rename', false],
      ['Move to…', false],
      ['Delete folder', true],
    ]);
  });

  it('says how to start when there is nothing, with no button to fold', async () => {
    await drawSidebar({ projects: [], folders: [] });

    expect({ text: findList().textContent, fold: screen.queryByRole('button', { name: /all folders$/ }) }).toEqual({
      text: 'No project yet. Create one from a GitHub issue, a Trello card or, for a free project, a title only.',
      fold: null,
    });
  });

  it('marks the open project, and the folded folder that hides it', async () => {
    const { update } = await drawSidebar({ selectedProjectId: 'csv', collapsed: ['bugs'] });
    const readMarks = () => ({
      current: findRow('CSV import', { hidden: true }).getAttribute('aria-current'),
      bugs: findRow('Bugs').closest('.contains-selection') !== null,
      squad: findRow('Squad').closest('.contains-selection') !== null,
    });

    const folded = readMarks();
    await userEvent.click(findRow('Bugs'));
    const unfolded = readMarks();
    await update({ selectedProjectId: 'spike' });

    expect({ folded, unfolded, other: readMarks() }).toEqual({
      folded: { current: 'page', bugs: true, squad: false },
      unfolded: { current: 'page', bugs: false, squad: false },
      other: { current: null, bugs: false, squad: false },
    });
  });

  it('asks the shell to open a project, or to create one, in a folder or not', async () => {
    const { asked } = await drawSidebar();

    await userEvent.click(findRow('Spike'));
    await userEvent.click(screen.getByRole('button', { name: 'New project' }));
    await choose('Bugs', 'New project here');

    expect({ opened: asked.openProject.mock.calls, created: asked.createProject.mock.calls }).toEqual({
      opened: [['spike']],
      created: [[null], ['bugs']],
    });
  });

  it('has no accessibility violation', async () => {
    const { host } = await drawSidebar({ selectedProjectId: 'csv' });

    expect(await listAxeViolations(host)).toEqual([]);
  });
});

describe('the folds of the sidebar', () => {
  it('folds one folder, then all, then unfolds all', async () => {
    await drawSidebar();

    await userEvent.click(findRow('Bugs'));
    const one = { rows: listRows(), isExpanded: findRow('Bugs').getAttribute('aria-expanded') };
    const toggleAll = screen.getByRole('button', { name: 'Collapse all folders' });
    const readIcon = () => toggleAll.querySelector('path')?.getAttribute('d');
    const collapseIcon = readIcon();
    await userEvent.click(toggleAll);
    const all = listRows();
    const expandIcon = readIcon();
    await userEvent.click(screen.getByRole('button', { name: 'Expand all folders' }));

    expect({ one, all, none: listRows().length }).toEqual({
      one: { rows: ['Imports0', 'Squad1', 'Bugs1', 'SpikeFree project · No issue'], isExpanded: 'false' },
      all: ['Imports0', 'Squad1', 'SpikeFree project · No issue'],
      none: 5,
    });
    expect({ collapseIcon, expandIcon }).toEqual({ collapseIcon: ICONS['collapse-all'][0].line, expandIcon: ICONS['expand-all'][0].line });
    expect(localStorage.getItem('collapsedFolders')).toBe('[]');
  });
});

describe('the dialogs of the folders', () => {
  it.each<{ label: string; open: () => Promise<void>; title: string; parentId: string | null }>([
    {
      label: 'outside every folder',
      open: () => userEvent.click(screen.getByRole('button', { name: 'New folder' })),
      title: 'New folder',
      parentId: null,
    },
    { label: 'in a folder', open: () => choose('Bugs', 'New subfolder'), title: 'New subfolder', parentId: 'bugs' },
  ])('creates a folder $label', async ({ open, title, parentId }) => {
    const { devaim } = await drawSidebar();

    await open();
    const dialog = screen.getByRole('dialog', { name: title });
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Crashes{Enter}');

    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(devaim.createFolder.mock.calls).toEqual([[{ name: 'Crashes', parentId }]]);
    expect(listRows()).toContain('Crashes0');
  });

  it('renames a folder from its current name, and gives the focus back to its menu at its new place', async () => {
    await drawSidebar();

    await choose('Imports', 'Rename');
    const dialog = screen.getByRole('dialog', { name: 'Rename folder' });
    const field = within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Name' });
    const nameBefore = field.value;
    await userEvent.clear(field);
    await userEvent.type(field, 'Tools');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));

    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect({ nameBefore, folders: listRows().slice(0, 4), focused: findFocusedName() }).toEqual({
      nameBefore: 'Imports',
      folders: ['Squad1', 'Bugs1', 'CSV importBug investigation · #101', 'Tools0'],
      focused: 'Actions for Tools',
    });
  });

  it.each([
    { name: 'Spike', title: 'Move the project', options: ['No folder', 'Imports', 'Squad', '\u2003Bugs'], destination: 'imports' },
    { name: 'Bugs', title: 'Move the folder', options: ['No folder', 'Imports', 'Squad'], destination: 'imports' },
  ])('moves $name from its menu, which gets the focus back in the new folder', async ({ name, title, options, destination }) => {
    await drawSidebar({ collapsed: ['imports'] });

    await choose(name, 'Move to…');
    const dialog = screen.getByRole('dialog', { name: title });
    const select = within(dialog).getByRole('combobox', { name: 'Folder' });
    const labels = within(select)
      .getAllByRole('option')
      .map((option) => option.textContent);
    await userEvent.selectOptions(select, destination);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));

    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect({ labels, imports: listRows()[0], isShown: listRows()[1]?.startsWith(name), focused: findFocusedName() }).toEqual({
      labels: options,
      imports: 'Imports1',
      isShown: true,
      focused: `Actions for ${name}`,
    });
  });

  it('takes a name of 1 to 60 characters', async () => {
    await drawSidebar();

    await userEvent.click(screen.getByRole('button', { name: 'New folder' }));
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' });

    expect({ isRequired: field.required, maxLength: field.maxLength }).toEqual({ isRequired: true, maxLength: 60 });
  });

  it('moves a project from the folder that holds it', async () => {
    await drawSidebar();

    await choose('CSV import', 'Move to…');

    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Folder' }).value).toBe('bugs');
  });

  it.each<{ dialogName: string; method: 'createFolder' | 'updateProject'; confirm: string; open: () => Promise<void> }>([
    {
      dialogName: 'New folder',
      method: 'createFolder',
      confirm: 'Create folder',
      open: async () => {
        await userEvent.click(screen.getByRole('button', { name: 'New folder' }));
        await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Crashes');
      },
    },
    { dialogName: 'Move the project', method: 'updateProject', confirm: 'Move', open: () => choose('Spike', 'Move to…') },
  ])(
    '$dialogName stays open while it saves, whatever the user presses, then says each failure',
    async ({ dialogName, method, confirm, open }) => {
      const { call, answers } = answerWhenTold<unknown[], never>();
      await drawSidebar({ [method]: call });
      await open();
      const dialog = screen.getByRole('dialog', { name: dialogName });
      const [cancel, submit] = ['Cancel', confirm].map((name) => within(dialog).getByRole('button', { name }));
      if (!cancel || !submit) throw new Error('The dialog has no buttons.');

      await userEvent.click(submit);
      await userEvent.click(cancel);
      const escape = new Event('cancel', { cancelable: true });
      dialog.dispatchEvent(escape);
      const readBusy = () => [cancel, submit].map((button) => button.getAttribute('aria-disabled'));
      const saving = { isOpen: dialog.isConnected, isEscapeHeld: escape.defaultPrevented, busy: readBusy() };
      answers[0]?.reject(new Error('EACCES'));
      const first = await within(dialog).findByRole('alert');
      const failed = { text: first.textContent, busy: readBusy() };
      await userEvent.click(submit);
      answers[1]?.reject(new Error('EACCES'));
      const second = await within(dialog).findByRole('alert');

      expect({ saving, failed, calls: call.mock.calls.length }).toEqual({
        saving: { isOpen: true, isEscapeHeld: true, busy: ['true', 'true'] },
        failed: { text: expect.stringContaining('EACCES') as string, busy: [null, null] },
        calls: 2,
      });
      // An alert drawn afresh: a screen reader says the same words again.
      expect(second).not.toBe(first);
    },
  );

  it('gives the focus back to the menu when the user cancels', async () => {
    await drawSidebar();
    await choose('Bugs', 'Rename');

    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    expect({ dialog: screen.queryByRole('dialog'), focused: findFocusedName() }).toEqual({ dialog: null, focused: 'Actions for Bugs' });
  });
});

describe('the deletion of a folder', () => {
  function setUpDeletion(options: Options = {}) {
    const { call, answers } = answerWhenTold<[string], FolderDeletion | null>();
    return drawSidebar({ ...options, deleteFolder: call }).then((drawn) => ({ ...drawn, call, answers }));
  }

  it('says so on its row, and leaves out of reach what is inside until it ends', async () => {
    const { answers } = await setUpDeletion();
    const readRows = () => ({
      squad: findRow('Squad').textContent,
      isBusy: findRow('Squad').closest('li')?.getAttribute('aria-busy') ?? null,
      menus: ['Squad', 'Bugs', 'CSV import', 'Imports'].map(
        (name) => screen.getByRole<HTMLButtonElement>('button', { name: `Actions for ${name}` }).disabled,
      ),
      bugs: findRow('Bugs').textContent.trim(),
      isProjectDisabled: (findRow('CSV import') as HTMLButtonElement).disabled,
      isDraggable: findRow('CSV import').parentElement?.getAttribute('draggable'),
    });

    await choose('Squad', 'Delete folder');
    const deleting = { ...readRows(), focused: findFocusedName() };
    answers[0]?.resolve(null);

    await vi.waitFor(() => {
      expect(readRows()).toEqual({
        squad: 'Squad1',
        isBusy: null,
        menus: [false, false, false, false],
        bugs: 'Bugs1',
        isProjectDisabled: false,
        isDraggable: 'true',
      });
    });
    expect({ deleting, focused: findFocusedName() }).toEqual({
      deleting: {
        squad: 'SquadDeleting…',
        isBusy: 'true',
        menus: [true, true, true, false],
        bugs: 'Bugs1',
        isProjectDisabled: true,
        isDraggable: 'false',
        focused: 'SquadDeleting…',
      },
      focused: 'Squad1',
    });
  });

  it.each<{ label: string; name: string; id: string; left: Pick<FolderDeletion, 'projects' | 'folders'>; focused: string }>([
    {
      label: 'the next row',
      name: 'Imports',
      id: 'imports',
      left: { projects: [SPIKE, CSV], folders: [SQUAD, BUGS] },
      focused: 'Squad1',
    },
    {
      label: 'the next row left',
      name: 'Squad',
      id: 'squad',
      left: { projects: [SPIKE], folders: [IMPORTS] },
      focused: 'SpikeFree project · No issue',
    },
    {
      label: 'the New folder button once the list is empty',
      name: 'Squad',
      id: 'squad',
      left: { projects: [], folders: [] },
      focused: 'New folder',
    },
  ])('gives the focus to $label, and tells the shell which projects went', async ({ name, id, left, focused }) => {
    const { answers, asked, call } = await setUpDeletion();

    await choose(name, 'Delete folder');
    answers[0]?.resolve({ ...left, failures: [] });

    await vi.waitFor(() => {
      expect(findFocusedName()).toBe(focused);
    });
    const removedIds = [SPIKE, CSV].filter((project) => !left.projects.includes(project)).map((project) => project.id);
    expect({ calls: call.mock.calls, deleted: asked.projectsDeleted.mock.calls }).toEqual({
      calls: [[id]],
      deleted: removedIds.length > 0 ? [[removedIds]] : [],
    });
  });

  it('leaves the focus to the control that the user reached meanwhile', async () => {
    const { answers } = await setUpDeletion();
    await choose('Imports', 'Delete folder');
    findRow('Spike').focus();

    answers[0]?.resolve({ projects: [SPIKE, CSV], folders: [SQUAD, BUGS], failures: [] });
    await vi.waitFor(() => {
      expect(listRows()).not.toContain('Imports0');
    });
    await nextTick();

    expect(findFocusedName()).toBe('SpikeFree project · No issue');
  });

  it.each([
    { count: 1, title: '1 project was not deleted', last: 'The agent and the terminals of this project were stopped.' },
    { count: 2, title: '2 projects were not deleted', last: 'The agents and the terminals of these projects were stopped.' },
  ])('says which projects are left and why, then gives the focus back to the folder ($count)', async ({ count, title, last }) => {
    const { answers } = await setUpDeletion();
    const failures = [
      {
        projectId: 'csv',
        name: 'CSV import',
        explanation: text('projects.deleteFolder.locked', { folder: '/tmp/csv' }),
        error: text('errors.unexpected', { message: 'locked' }),
      },
      { projectId: 'spike', name: 'Spike', explanation: null, error: text('errors.unexpected', { message: 'busy' }) },
    ].slice(0, count);

    await choose('Bugs', 'Delete folder');
    answers[0]?.resolve({ projects: [SPIKE, CSV], folders: [SQUAD, BUGS, IMPORTS], failures });
    const dialog = await screen.findByRole('dialog', { name: title });
    const described = (dialog.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '');
    const items = within(dialog)
      .getAllByRole('listitem')
      .map((item) => [...item.children].map((part) => part.textContent));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));

    expect(described[0]).toMatch(/^devaim deleted everything else\./);
    expect(described[1]).toContain('CSV import');
    expect(described[2]).toBe(last);
    expect(items).toHaveLength(count);
    expect(items[0]?.[0]).toBe('CSV import');
    expect(items.map((parts) => parts.length)).toEqual([3, 2].slice(0, count));
    expect({ dialog: screen.queryByRole('dialog'), focused: findFocusedName() }).toEqual({ dialog: null, focused: 'Bugs1' });
  });

  it('gives the focus back to the folder when the next project took it before the dialog opened', async () => {
    const { answers, asked } = await setUpDeletion();
    const terminal = document.createElement('textarea');
    document.body.append(terminal);
    // The shell opens the next project, whose terminal takes the focus.
    asked.projectsDeleted.mockImplementation(() => {
      terminal.focus();
    });
    const failures = [{ projectId: 'spike', name: 'Spike', explanation: null, error: text('errors.unexpected', { message: 'busy' }) }];

    await choose('Squad', 'Delete folder');
    answers[0]?.resolve({ projects: [SPIKE], folders: [SQUAD, IMPORTS], failures });
    const dialog = await screen.findByRole('dialog', { name: '1 project was not deleted' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    terminal.remove();

    expect({ deletions: asked.projectsDeleted.mock.calls.length, focused: findFocusedName() }).toEqual({ deletions: 1, focused: 'Squad0' });
  });

  it('tells the shell which projects went, even when others are left', async () => {
    const { answers, asked } = await setUpDeletion();
    const failures = [{ projectId: 'spike', name: 'Spike', explanation: null, error: text('errors.unexpected', { message: 'busy' }) }];

    await choose('Squad', 'Delete folder');
    answers[0]?.resolve({ projects: [SPIKE], folders: [SQUAD, IMPORTS], failures });
    await screen.findByRole('dialog', { name: '1 project was not deleted' });

    expect(asked.projectsDeleted.mock.calls).toEqual([[['csv']]]);
  });

  it('opens over the dialog that the user fills in, which keeps what it holds', async () => {
    const { answers } = await setUpDeletion();
    await choose('Imports', 'Delete folder');
    await userEvent.click(screen.getByRole('button', { name: 'New folder' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Crashes');

    answers[0]?.reject(new Error('locked'));
    const problem = await screen.findByRole('dialog', { name: 'The folder was not deleted' });
    await userEvent.click(within(problem).getByRole('button', { name: 'Close' }));

    expect({
      dialogs: screen.getAllByRole('dialog').map((dialog) => within(dialog).getByRole('heading').textContent),
      name: screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' }).value,
      isFocusedAgain: document.activeElement === screen.getByRole('textbox', { name: 'Name' }),
    }).toEqual({ dialogs: ['New folder'], name: 'Crashes', isFocusedAgain: true });
  });

  it('tells each of two deletions that fail, the last one first', async () => {
    const { answers } = await setUpDeletion();
    await choose('Imports', 'Delete folder');
    await choose('Bugs', 'Delete folder');

    answers[0]?.reject(new Error('Imports is locked'));
    answers[1]?.reject(new Error('Bugs is locked'));
    await vi.waitFor(() => {
      expect(screen.getAllByRole('dialog')).toHaveLength(2);
    });
    const listTexts = () => screen.queryAllByRole('dialog').map((dialog) => dialog.querySelector('p')?.textContent);
    const both = listTexts();
    await userEvent.click(within(screen.getAllByRole('dialog')[1] ?? document.body).getByRole('button', { name: 'Close' }));

    expect({ both, one: listTexts() }).toEqual({ both: ['Imports is locked', 'Bugs is locked'], one: ['Imports is locked'] });
  });

  it('gives the focus back to the folder, even when it was lost meanwhile', async () => {
    const { answers } = await setUpDeletion();
    await choose('Imports', 'Delete folder');
    (document.activeElement as HTMLElement).blur();
    answers[0]?.resolve(null);
    await vi.waitFor(() => {
      expect(findFocusedName()).toBe('Imports0');
    });

    await choose('Imports', 'Delete folder');
    (document.activeElement as HTMLElement).blur();
    answers[1]?.reject(new Error('locked'));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }));

    expect(findFocusedName()).toBe('Imports0');
  });

  it('says why the folder was not deleted', async () => {
    const { answers, asked } = await setUpDeletion();

    await choose('Imports', 'Delete folder');
    answers[0]?.reject(new Error('No folder with id imports.'));
    const dialog = await screen.findByRole('dialog', { name: 'The folder was not deleted' });

    expect(document.getElementById(dialog.getAttribute('aria-describedby') ?? '')?.textContent).toContain('No folder with id imports.');
    expect(asked.projectsDeleted).not.toHaveBeenCalled();
    expect(await listAxeViolations(dialog)).toEqual([]);
  });
});

describe('a drag in the sidebar', () => {
  it.each([
    { name: 'Spike', target: 'Bugs', expected: ['spike', { folderId: 'bugs' }] },
    { name: 'Spike', target: 'CSV import', expected: ['spike', { folderId: 'bugs' }] },
    { name: 'CSV import', target: 'Spike', expected: ['csv', { folderId: null }] },
  ])('moves $name to the folder of $target, and keeps the focus on it', async ({ name, target, expected }) => {
    const { devaim } = await drawSidebar();
    findRow(name).focus();

    const { isAccepted } = await drag(name, findRow(target));

    await vi.waitFor(() => {
      expect(devaim.updateProject.mock.calls).toEqual([expected]);
    });
    await nextTick();
    expect({ isAccepted, isFocusKept: findFocusedName().startsWith(name) }).toEqual({ isAccepted: true, isFocusKept: true });
  });

  it('moves a folder out of every folder when it is dropped on the list', async () => {
    const { devaim } = await drawSidebar();

    await drag('Bugs', findList());

    expect(devaim.updateFolder.mock.calls).toEqual([['bugs', { parentId: null }]]);
  });

  it.each([
    { name: 'Squad', target: 'Bugs', reason: 'a folder into itself' },
    { name: 'Bugs', target: 'Squad', reason: 'where it is' },
    { name: 'Spike', target: 'Spike', reason: 'where it is' },
  ])('refuses to move $name on $target: $reason, even over the list around it', async ({ name, target }) => {
    const { devaim } = await drawSidebar();

    const { isAccepted } = await drag(name, findRow(target));

    expect({ isAccepted, folders: devaim.updateFolder.mock.calls, projects: devaim.updateProject.mock.calls }).toEqual({
      isAccepted: false,
      folders: [],
      projects: [],
    });
  });

  it.each(['Squad', 'Bugs', 'CSV import'])('refuses to move anything into a folder being deleted, over %s', async (target) => {
    const { call } = answerWhenTold<[string], FolderDeletion | null>();
    const { devaim } = await drawSidebar({ deleteFolder: call });
    await choose('Squad', 'Delete folder');

    const { isAccepted } = await drag('Spike', findRow(target));

    expect({ isAccepted, calls: devaim.updateProject.mock.calls }).toEqual({ isAccepted: false, calls: [] });
  });

  it('forgets the row once its drag ends: what comes from elsewhere is refused', async () => {
    const { devaim } = await drawSidebar();
    const [row, target] = [findRow('Spike').parentElement ?? document.body, findRow('Bugs')];
    await fireEvent(row, new Event('dragstart', { bubbles: true }));
    await fireEvent(target, new Event('dragover', { bubbles: true, cancelable: true }));
    await fireEvent(row, new Event('dragend', { bubbles: true }));
    const marked = document.querySelectorAll('.is-drop-target').length;

    const over = new Event('dragover', { bubbles: true, cancelable: true });
    await fireEvent(target, over);
    await fireEvent(target, new Event('drop', { bubbles: true, cancelable: true }));

    expect({ marked, isAccepted: over.defaultPrevented, calls: devaim.updateProject.mock.calls }).toEqual({
      marked: 0,
      isAccepted: false,
      calls: [],
    });
  });

  it('marks the list under the pointer, when the row can leave its folder', async () => {
    await drawSidebar();
    const row = findRow('CSV import').parentElement ?? document.body;

    await fireEvent(row, new Event('dragstart', { bubbles: true }));
    await fireEvent(findList(), new Event('dragover', { bubbles: true, cancelable: true }));
    const over = findList().classList.contains('is-drop-target');
    await fireEvent(findList(), new MouseEvent('dragleave', { bubbles: true, relatedTarget: document.body }));

    expect({ over, left: findList().classList.contains('is-drop-target') }).toEqual({ over: true, left: false });
  });

  it('marks the row under the pointer, and no other once the pointer leaves it', async () => {
    await drawSidebar();
    const [row, target] = [findRow('Spike').parentElement ?? document.body, findRow('Bugs').parentElement ?? document.body];
    const readMarked = () => [...document.querySelectorAll('.is-drop-target')].map((element) => element.textContent);

    await fireEvent(row, new Event('dragstart', { bubbles: true }));
    await fireEvent(target, new Event('dragover', { bubbles: true, cancelable: true }));
    const over = readMarked();
    await fireEvent(target, new MouseEvent('dragleave', { bubbles: true, relatedTarget: findRow('Bugs') }));
    const inside = readMarked();
    await fireEvent(target, new MouseEvent('dragleave', { bubbles: true, relatedTarget: findRow('Imports') }));

    expect({ over, inside, left: readMarked() }).toEqual({ over: ['Bugs1'], inside: ['Bugs1'], left: [] });
  });

  it('says why a drop failed, until the next one works', async () => {
    const { devaim } = await drawSidebar({ updateProject: () => Promise.reject(new Error('EACCES')) });
    const listAlerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent);

    const before = listAlerts();
    await drag('Spike', findRow('Bugs'));
    await vi.waitFor(() => {
      expect(listAlerts()).toHaveLength(1);
    });
    const failed = listAlerts();
    const firstAlert = screen.getByRole('alert');
    await drag('Spike', findRow('Bugs'));
    await vi.waitFor(() => {
      expect(screen.getByRole('alert')).not.toBe(firstAlert);
    });
    devaim.updateProject.mockResolvedValue({ ...SPIKE, folderId: 'bugs' });
    await drag('Spike', findRow('Bugs'));

    await vi.waitFor(() => {
      expect(listAlerts()).toEqual([]);
    });
    expect({ before, failed: failed[0]?.includes('EACCES') }).toEqual({ before: [], failed: true });
  });
});

describe('the focus in the sidebar', () => {
  it.each(['Spike', 'Actions for Spike', 'Squad'])('stays on %s while a project changes', async (name) => {
    const { devaim } = await drawSidebar();
    const control = screen.getByRole('button', { name: new RegExp(`^${name}`) });
    control.focus();

    devaim.emit('projectUpdated', { ...SPIKE, status: 'setup-failed' });
    await nextTick();

    expect(listRows()).toContain('SpikeFree project · No issueFailed');
    expect(document.activeElement).toBe(control);
  });

  it('stays on a project while another one comes over it', async () => {
    const { devaim } = await drawSidebar();
    findRow('Spike').focus();

    devaim.emit('projectUpdated', generateProject({ issue: generateIssue({ title: 'Release notes' }) }));
    await nextTick();

    expect({
      rows: listRows()
        .slice(4)
        .map((name) => name.slice(0, 5)),
      focused: findFocusedName().slice(0, 5),
    }).toEqual({
      rows: ['Relea', 'Spike'],
      focused: 'Spike',
    });
  });

  it('stays in the menu of a row while a project changes, then goes back to its button', async () => {
    const { devaim } = await drawSidebar();
    await openMenu('Spike');

    devaim.emit('projectUpdated', { ...SPIKE, status: 'setup-failed' });
    await nextTick();
    const inMenu = findFocusedName();
    await userEvent.keyboard('{Escape}');

    expect({ inMenu, after: findFocusedName() }).toEqual({ inMenu: 'Move to…', after: 'Actions for Spike' });
  });
});
