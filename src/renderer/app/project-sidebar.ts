import { buildPill, h, setAttributeText, setChildren } from '#renderer/shared/dom.ts';
import { formatIssueReference } from '#renderer/shared/format.ts';
import { type IconName, buildIcon } from '#renderer/shared/icons.ts';
import { readStoredValue, storeValue } from '#renderer/shared/local-preferences.ts';
import { type MenuItem, openMenu } from '#renderer/shared/menu.ts';
import type { Project, ProjectFolder, ProjectTypeLabels } from '#shared/contract';
import { type FolderNode, type FolderTree, buildFolderTree, collectDescendantIds, listFolderPathIds } from '#shared/folder-tree.ts';
import { type Text, text } from '#shared/i18n/text.ts';

export type Selection = string | 'tasks' | 'settings' | 'help' | null;

export const VIEW_SELECTIONS = ['tasks', 'settings', 'help'];

export interface SidebarItem {
  kind: 'project' | 'folder';
  id: string;
}

export interface SidebarActions {
  select(selection: Selection): void;
  createProject(folderId: string | null): void;
  createFolder(parentId: string | null): void;
  renameFolder(folder: ProjectFolder): void;
  deleteFolder(folder: ProjectFolder): void;
  moveItem(item: SidebarItem, folderId: string | null): void;
  chooseDestination(item: SidebarItem): void;
}

export interface SidebarState {
  projects: Project[];
  folders: ProjectFolder[];
  selection: Selection;
  deletingFolderIds: string[];
}

const COLLAPSED_FOLDERS_KEY = 'collapsedFolders';

export function createProjectSidebar({
  projectTypes,
  actions,
  headerActions = [],
}: {
  projectTypes: ProjectTypeLabels;
  actions: SidebarActions;
  headerActions?: HTMLElement[];
}) {
  const collapsedFolderIds = new Set(readCollapsedFolderIds());
  let state: SidebarState = { projects: [], folders: [], selection: null, deletingFolderIds: [] };
  let busyFolderIds = new Set<string>();
  let draggedItem: SidebarItem | null = null;

  const list = h('nav', {
    class: 'project-list',
    'aria-label': text('projects.sidebar.projects'),
    onDragover: (event: DragEvent) => allowDrop(event, null, list),
    onDragleave: (event: DragEvent) => clearDropTarget(event, list),
    onDrop: (event: DragEvent) => drop(event, null, list),
  });
  const collapseAllButton = buildIconButton('collapse-all', text('projects.sidebar.collapseAll'), toggleAllFolders);
  const viewButtons = new Map(
    [
      { view: 'tasks', label: text('common.scheduledTasks') },
      { view: 'settings', label: text('common.settings') },
      { view: 'help', label: text('projects.sidebar.help') },
    ].map(({ view, label }) => [
      view,
      h('button', { class: 'sidebar-nav-item', type: 'button', onClick: () => actions.select(view) }, label),
    ]),
  );
  const element = h(
    'aside',
    { class: 'sidebar' },
    h(
      'div',
      { class: 'sidebar-header' },
      h('span', { class: 'sidebar-title' }, text('projects.sidebar.projects')),
      h(
        'div',
        { class: 'sidebar-actions' },
        headerActions,
        collapseAllButton,
        buildIconButton('folder-plus', text('projects.sidebar.newFolder'), () => actions.createFolder(null)),
        buildIconButton('plus', text('common.newProject'), () => actions.createProject(null)),
      ),
    ),
    list,
    h('div', { class: 'sidebar-footer' }, [...viewButtons.values()]),
  );

  return { element, render, revealFolder, focusFolder };

  function render(nextState: SidebarState): void {
    state = nextState;
    busyFolderIds = new Set(state.deletingFolderIds.flatMap((folderId) => [folderId, ...collectDescendantIds(state.folders, folderId)]));
    for (const [view, button] of viewButtons) {
      button.classList.toggle('is-selected', state.selection === view);
      button.setAttribute('aria-current', state.selection === view ? 'page' : 'false');
    }
    updateCollapseAllButton();
    setChildren(
      list,
      state.projects.length === 0 && state.folders.length === 0
        ? h('p', { class: 'sidebar-empty' }, text('projects.sidebar.empty'))
        : buildGroup(buildFolderTree(state.folders, state.projects), { depth: 0, folderId: null, isBusy: false }),
    );
  }

  function revealFolder(folderId: string | null): void {
    for (const pathFolderId of listFolderPathIds(state.folders, folderId)) collapsedFolderIds.delete(pathFolderId);
    saveCollapsedFolderIds();
  }

  function focusFolder(folderId: string): void {
    list.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(buildFolderFocusKey(folderId))}"]`)?.focus();
  }

  function buildGroup(
    level: FolderTree,
    { depth, folderId, isBusy }: { depth: number; folderId: string | null; isBusy: boolean },
  ): HTMLUListElement {
    return h(
      'ul',
      { class: 'tree-group' },
      level.folders.map((node) => buildFolderItem(node, depth)),
      level.projects.map((project) => buildProjectItem(project, { depth, folderId, isBusy })),
    );
  }

  function buildFolderItem(node: FolderNode, depth: number): HTMLLIElement {
    const { folder } = node;
    const isDeleting = state.deletingFolderIds.includes(folder.id);
    const isBusy = busyFolderIds.has(folder.id);
    const group = buildGroup(node, { depth: depth + 1, folderId: folder.id, isBusy });
    group.id = `folder-group-${folder.id}`;
    group.hidden = collapsedFolderIds.has(folder.id);
    const toggle = h(
      'button',
      {
        class: 'folder-toggle',
        type: 'button',
        'aria-expanded': String(!group.hidden),
        'aria-controls': group.id,
        'data-focus-key': buildFolderFocusKey(folder.id),
        onClick: toggleFolder,
      },
      buildIcon('chevron'),
      buildIcon('folder'),
      h('span', { class: 'folder-name' }, folder.name),
      isDeleting
        ? h('span', { class: 'folder-status' }, text('projects.sidebar.deleting'))
        : h(
            'span',
            { class: 'folder-count', title: text('projects.sidebar.projectCount', { count: node.projectCount }) },
            String(node.projectCount),
          ),
    );
    const row = buildRow(
      { item: { kind: 'folder', id: folder.id }, dropFolderId: folder.id, depth, isBusy },
      toggle,
      buildMenuButton(text('projects.sidebar.actionsLabel', { name: folder.name }), isBusy, [
        { label: text('projects.sidebar.newProjectHere'), onSelect: () => actions.createProject(folder.id) },
        { label: text('projects.sidebar.newSubfolder'), onSelect: () => actions.createFolder(folder.id) },
        { label: text('projects.sidebar.rename'), onSelect: () => actions.renameFolder(folder) },
        { label: text('projects.sidebar.moveTo'), onSelect: () => actions.chooseDestination({ kind: 'folder', id: folder.id }) },
        { label: text('projects.sidebar.deleteFolder'), onSelect: () => actions.deleteFolder(folder), isDanger: true },
      ]),
    );
    updateSelectionMarker();
    return h('li', { class: 'tree-item', 'aria-busy': isDeleting ? 'true' : null }, row, group);

    function toggleFolder(): void {
      group.hidden = !group.hidden;
      toggle.setAttribute('aria-expanded', String(!group.hidden));
      if (group.hidden) collapsedFolderIds.add(folder.id);
      else collapsedFolderIds.delete(folder.id);
      saveCollapsedFolderIds();
      updateSelectionMarker();
      updateCollapseAllButton();
    }

    function updateSelectionMarker(): void {
      row.classList.toggle('contains-selection', group.hidden && containsProject(node, state.selection));
    }
  }

  function buildProjectItem(
    project: Project,
    { depth, folderId, isBusy }: { depth: number; folderId: string | null; isBusy: boolean },
  ): HTMLLIElement {
    const isSelected = project.id === state.selection;
    const row = buildRow(
      { item: { kind: 'project', id: project.id }, dropFolderId: folderId, depth, isBusy },
      h(
        'button',
        {
          class: 'project-item',
          type: 'button',
          'aria-current': isSelected ? 'page' : 'false',
          disabled: isBusy,
          onClick: () => actions.select(project.id),
        },
        h('span', { class: `type-marker type-${project.type}`, 'aria-hidden': 'true' }),
        h(
          'span',
          { class: 'project-item-text' },
          h('span', { class: 'project-item-title' }, project.issue.title),
          h('span', { class: 'project-item-meta' }, text(projectTypes[project.type].label), ' · ', formatIssueReference(project.issue)),
        ),
        project.status === 'setting-up' ? buildPill(text('projects.sidebar.setup')) : null,
        project.status === 'setup-failed' ? buildPill(text('projects.sidebar.failed'), 'danger') : null,
      ),
      buildMenuButton(text('projects.sidebar.actionsLabel', { name: project.issue.title }), isBusy, [
        { label: text('projects.sidebar.moveTo'), onSelect: () => actions.chooseDestination({ kind: 'project', id: project.id }) },
      ]),
    );
    row.classList.toggle('is-selected', isSelected);
    return h('li', { class: 'tree-item' }, row);
  }

  function buildRow(
    { item, dropFolderId, depth, isBusy }: { item: SidebarItem; dropFolderId: string | null; depth: number; isBusy: boolean },
    ...children: HTMLElement[]
  ): HTMLDivElement {
    const row = h(
      'div',
      {
        class: `tree-row ${item.kind}-row`,
        draggable: String(!isBusy),
        onDragstart: (event: DragEvent) => startDrag(event, item),
        onDragend: endDrag,
        onDragover: (event: DragEvent) => allowDrop(event, dropFolderId, row),
        onDragleave: (event: DragEvent) => clearDropTarget(event, row),
        onDrop: (event: DragEvent) => drop(event, dropFolderId, row),
      },
      children,
    );
    row.style.setProperty('--depth', String(depth));
    return row;
  }

  function startDrag(event: DragEvent, item: SidebarItem): void {
    event.stopPropagation();
    draggedItem = item;
    if (!event.dataTransfer) return;
    event.dataTransfer.setData('text/plain', item.id);
    event.dataTransfer.effectAllowed = 'move';
  }

  function endDrag(): void {
    draggedItem = null;
    for (const target of element.querySelectorAll('.is-drop-target')) target.classList.remove('is-drop-target');
  }

  function allowDrop(event: DragEvent, folderId: string | null, target: HTMLElement): void {
    if (!draggedItem) return;
    event.stopPropagation();
    if (!canMoveInto(draggedItem, folderId)) return;
    event.preventDefault();
    target.classList.add('is-drop-target');
  }

  function clearDropTarget(event: DragEvent, target: HTMLElement): void {
    if (!target.contains(event.relatedTarget as Node | null)) target.classList.remove('is-drop-target');
  }

  function drop(event: DragEvent, folderId: string | null, target: HTMLElement): void {
    target.classList.remove('is-drop-target');
    const item = draggedItem;
    if (!item) return;
    event.stopPropagation();
    if (!canMoveInto(item, folderId)) return;
    event.preventDefault();
    endDrag();
    actions.moveItem(item, folderId);
  }

  function canMoveInto(item: SidebarItem, folderId: string | null): boolean {
    if (findCurrentFolderId(item) === folderId || (folderId !== null && busyFolderIds.has(folderId))) return false;
    if (item.kind === 'project' || folderId === null) return true;
    return folderId !== item.id && !collectDescendantIds(state.folders, item.id).includes(folderId);
  }

  function findCurrentFolderId(item: SidebarItem): string | null {
    if (item.kind === 'project') return state.projects.find((project) => project.id === item.id)?.folderId ?? null;
    return state.folders.find((folder) => folder.id === item.id)?.parentId ?? null;
  }

  function toggleAllFolders(): void {
    if (isAnyFolderExpanded()) for (const folder of state.folders) collapsedFolderIds.add(folder.id);
    else collapsedFolderIds.clear();
    saveCollapsedFolderIds();
    render(state);
  }

  function updateCollapseAllButton(): void {
    const label = isAnyFolderExpanded() ? text('projects.sidebar.collapseAll') : text('projects.sidebar.expandAll');
    collapseAllButton.hidden = state.folders.length === 0;
    setAttributeText(collapseAllButton, 'title', label);
    setAttributeText(collapseAllButton, 'aria-label', label);
    setChildren(collapseAllButton, buildIcon(isAnyFolderExpanded() ? 'collapse-all' : 'expand-all'));
  }

  function isAnyFolderExpanded(): boolean {
    return state.folders.some((folder) => !collapsedFolderIds.has(folder.id));
  }

  function saveCollapsedFolderIds(): void {
    storeValue(COLLAPSED_FOLDERS_KEY, JSON.stringify([...collapsedFolderIds]));
  }
}

function buildFolderFocusKey(folderId: string): string {
  return `folder:${folderId}`;
}

function buildIconButton(icon: IconName, label: Text | string, onClick: () => void): HTMLButtonElement {
  return h('button', { class: 'icon-button', type: 'button', title: label, 'aria-label': label, onClick }, buildIcon(icon));
}

function buildMenuButton(label: Text | string, isDisabled: boolean, items: MenuItem[]): HTMLButtonElement {
  const button = h(
    'button',
    {
      class: 'row-menu-button',
      type: 'button',
      title: label,
      'aria-label': label,
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
      disabled: isDisabled,
      onClick: () => openMenu(button, items),
    },
    buildIcon('more'),
  );
  return button;
}

function containsProject(node: FolderTree, projectId: string | null): boolean {
  return node.projects.some((project) => project.id === projectId) || node.folders.some((child) => containsProject(child, projectId));
}

function readCollapsedFolderIds(): string[] {
  try {
    const storedIds: unknown = JSON.parse(readStoredValue(COLLAPSED_FOLDERS_KEY) ?? '[]');
    return Array.isArray(storedIds) ? storedIds.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
