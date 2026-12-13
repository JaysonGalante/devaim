import type { ConfluenceTree, PageNode } from '../../shared/contract/knowledge.ts';
import type { Project } from '../../shared/contract/projects.ts';
import { findPageNode } from '../../shared/page-tree.ts';
import { devaim } from '../shared/api.ts';
import { type Tone, buildButton, buildCard, buildMutedText, buildPill, h, setChildren } from '../shared/dom.ts';
import { formatError, formatRelativeTime } from '../shared/format.ts';
import { t } from '../shared/i18n.ts';
import { renderMarkdown, routeLinksToBrowser } from '../shared/markdown.ts';
import { createMarkdownEditor } from '../shared/markdown-panels.ts';
import type { Panel } from '../shared/panel.ts';

const STALE_AFTER_MS = 10 * 60 * 1000;
const LOCAL_STATE_PILLS: Record<string, { label: string; tone: Tone }> = {
  changed: { label: t('Changed'), tone: 'accent' },
  conflict: { label: t('Conflict'), tone: 'danger' },
};

export function createConfluencePages(initialProject: Project): Panel {
  let project = initialProject;
  let tree: ConfluenceTree | null = null;
  let selectedPageId: string | null = null;
  let editor: Panel | null = null;
  const syncState = h('span', { class: 'muted', role: 'status' });
  const actionError = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const treeView = h('nav', { class: 'page-tree', 'aria-label': t('Confluence pages') });
  const pageActions = h('div', { class: 'card-actions' });
  const reader = h('article', { class: 'markdown-body page-reader' });
  const pageArea = h('div', { class: 'page-reader-scroll' }, reader);
  const element = h('div');
  routeLinksToBrowser(reader);
  render();
  if (project.confluencePageId) loadTree();
  return { element };

  function render(): void {
    if (!project.confluencePageId) {
      setChildren(element, buildCard({ title: t('Confluence pages') }, buildLinkForm()));
      return;
    }
    setChildren(
      element,
      buildCard(
        { title: t('Confluence pages'), actions: [syncState, buildButton(t('Sync now'), sync, { variant: 'quiet' })] },
        h(
          'p',
          { class: 'field-hint' },
          t(
            'You and the agent can edit the copied pages. devaim pushes a page to Confluence only when you click “Push to Confluence” and confirm.',
          ),
        ),
        actionError,
        h('div', { class: 'page-browser' }, treeView, h('div', { class: 'page-pane' }, pageActions, pageArea)),
      ),
    );
  }

  function buildLinkForm(): HTMLElement {
    const input = h('input', {
      class: 'input',
      type: 'url',
      placeholder: 'https://….atlassian.net/wiki/spaces/KEY/pages/123456/Title',
      'aria-label': t('Confluence page URL'),
    });
    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    return h(
      'form',
      {
        class: 'inline-form',
        onSubmit: async (event: Event) => {
          event.preventDefault();
          try {
            project = await devaim.updateProject(project.id, { confluencePageUrl: input.value });
            render();
            sync();
          } catch (linkError) {
            error.textContent = formatError(linkError);
            error.hidden = false;
          }
        },
      },
      buildMutedText(t('Link the root page of the investigation. devaim copies it and its subpages for the agent.')),
      h(
        'div',
        { class: 'input-row' },
        input,
        buildButton(t('Link page'), () => {}, { variant: 'primary', size: 'regular', type: 'submit' }),
      ),
      error,
    );
  }

  async function loadTree(): Promise<void> {
    tree = await devaim.readConfluenceTree(project.id);
    renderTree();
    if (!tree || Date.now() - new Date(tree.syncedAt).getTime() > STALE_AFTER_MS) sync();
  }

  async function refreshTree(): Promise<void> {
    tree = await devaim.readConfluenceTree(project.id);
    renderTree();
  }

  async function sync(): Promise<void> {
    syncState.textContent = t('Syncing…');
    try {
      tree = await devaim.syncConfluence(project.id);
      renderTree();
      if (selectedPageId && !editor) showPage(selectedPageId);
    } catch (error) {
      syncState.textContent = t('Sync failed: {error}', { error: formatError(error) });
    }
  }

  function renderTree(): void {
    if (!tree) {
      syncState.textContent = t('Not synced yet');
      setChildren(treeView, buildMutedText(t('No page copied yet.')));
      return;
    }
    syncState.textContent = t('Synced {time}', { time: formatRelativeTime(tree.syncedAt) });
    setChildren(treeView, h('ul', { class: 'page-tree-list' }, buildPageItem(tree.root)));
    if (!selectedPageId) showPage(tree.root.id);
    else renderPageActions();
  }

  function buildPageItem(node: PageNode): HTMLLIElement {
    const pill = LOCAL_STATE_PILLS[node.localState ?? 'synced'];
    const isSelected = node.id === selectedPageId;
    return h(
      'li',
      {},
      h(
        'button',
        {
          class: `page-link${isSelected ? ' is-selected' : ''}`,
          type: 'button',
          'aria-current': isSelected ? 'page' : null,
          onClick: () => showPage(node.id),
        },
        h('span', { class: 'page-link-title' }, node.title),
        pill ? buildPill(pill.label, pill.tone) : null,
      ),
      node.children.length > 0 ? h('ul', {}, node.children.map(buildPageItem)) : null,
    );
  }

  async function showPage(pageId: string): Promise<void> {
    await closeEditor();
    selectedPageId = pageId;
    if (tree) setChildren(treeView, h('ul', { class: 'page-tree-list' }, buildPageItem(tree.root)));
    renderPageActions();
    setChildren(pageArea, reader);
    const content = await devaim.readConfluencePage(project.id, pageId);
    if (content === null) setChildren(reader, buildMutedText(t('This page is not copied yet. Sync again.')));
    else renderMarkdown(reader, content);
  }

  function renderPageActions(): void {
    const node = tree && selectedPageId ? findPageNode(tree.root, selectedPageId) : null;
    if (!node) {
      setChildren(pageActions);
      return;
    }
    setChildren(
      pageActions,
      editor ? buildButton(t('Done editing'), () => showPage(node.id)) : buildButton(t('Edit'), () => editPage(node.id)),
      buildButton(t('Push to Confluence'), () => runAction(() => pushPage(node.id)), {
        variant: 'primary',
        disabled: node.localState !== 'changed',
        title: node.localState === 'conflict' ? t('Confluence has a newer version of this page.') : null,
      }),
      node.localState !== 'synced'
        ? buildButton(t('Discard local changes'), () => runAction(() => discardChanges(node.id)), { variant: 'danger-quiet' })
        : null,
      buildButton(t('Open in Confluence'), () => devaim.openExternal(node.url), { variant: 'quiet' }),
      node.localState === 'conflict'
        ? h(
            'p',
            { class: 'form-error' },
            t('Confluence has a newer version of this page. Discard your local changes to get it, then apply them again.'),
          )
        : null,
    );
  }

  async function editPage(pageId: string): Promise<void> {
    await closeEditor();
    editor = createMarkdownEditor({
      projectId: project.id,
      fileName: `confluence/pages/${pageId}.md`,
      placeholder: t('Write the page'),
      onSaved: refreshTree,
    });
    setChildren(pageArea, editor.element);
    renderPageActions();
  }

  async function closeEditor(): Promise<void> {
    if (!editor) return;
    const closingEditor = editor;
    editor = null;
    await closingEditor.dispose?.();
    await refreshTree();
  }

  async function pushPage(pageId: string): Promise<void> {
    await closeEditor();
    const pushedTree = await devaim.pushConfluencePage(project.id, pageId);
    if (!pushedTree) return;
    tree = pushedTree;
    renderTree();
    syncState.textContent = t('Pushed to Confluence.');
  }

  async function discardChanges(pageId: string): Promise<void> {
    await closeEditor();
    if (!(await devaim.discardConfluenceChanges(project.id, pageId))) return;
    await sync();
    showPage(pageId);
  }

  async function runAction(action: () => Promise<void>): Promise<void> {
    actionError.hidden = true;
    try {
      await action();
    } catch (error) {
      actionError.textContent = formatError(error);
      actionError.hidden = false;
      await refreshTree();
    }
  }
}
